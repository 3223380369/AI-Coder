'use strict';
// 用 GitHub 接口推送源码（不需要本地 git）。
// 做法：拉远端最新树的 sha，和本地文件逐个比对，只传变化的部分，最后一次提交。
const https = require('https');
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');

const TOKEN = process.env.GH_TOKEN;
const REPO = process.env.GH_REPO || '3223380369/AI-Coder';
const ROOT = process.env.GH_ROOT || 'D:\\codeagent\\pc';
const DRY = process.argv.includes('--dry');

if (!TOKEN) { console.error('缺少令牌'); process.exit(1); }

function api(method, p, body) {
  return new Promise((resolve, reject) => {
    const data = body ? JSON.stringify(body) : null;
    const req = https.request({
      hostname: 'api.github.com', path: p, method,
      headers: {
        Authorization: 'Bearer ' + TOKEN, 'User-Agent': 'AICoder-Push',
        Accept: 'application/vnd.github+json', 'Content-Type': 'application/json',
        'Content-Length': data ? Buffer.byteLength(data) : 0,
      },
    }, r => {
      let s = '';
      r.on('data', d => { s += d; });
      r.on('end', () => {
        if (r.statusCode >= 400) return reject(new Error(r.statusCode + ' ' + s.slice(0, 400)));
        resolve(s ? JSON.parse(s) : null);
      });
    });
    req.on('error', reject);
    if (data) req.write(data);
    req.end();
  });
}

function blobSha(buf) {
  const h = crypto.createHash('sha1');
  h.update('blob ' + Buffer.byteLength(buf) + '\0');
  h.update(buf);
  return h.digest('hex');
}

const SKIP_DIRS = new Set(['node_modules', '.git', 'dist', 'runtime', 'tmp', '.cache', 'build', 'out']);
// 编辑过程中留下的临时备份文件，不进仓库。
// .bak / .bak-prompt / .bak-models / xxx.bak-20261222 这类一律不推。
const SKIP_FILE_RE = /\.(portable|withroutes|v2|bak|orig|old|rej)([-.].*)?$|\.log$|^tmp-|\.swp$|~$/i;
// 运行时产生的本地文件，不进仓库（用户自己的设置和数据不该公开）。
const SKIP_NAMES = new Set(['settings.json', 'docs.json', 'vectors.json']);

function walk(dir, out, relBase) {
  let ents = [];
  try { ents = fs.readdirSync(dir, { withFileTypes: true }); } catch (_) { return; }
  for (const e of ents) {
    const full = path.join(dir, e.name);
    const rel = relBase ? relBase + '/' + e.name : e.name;
    if (e.isDirectory()) {
      if (SKIP_DIRS.has(e.name)) continue;
      walk(full, out, rel);
    } else if (e.isFile()) {
      if (SKIP_FILE_RE.test(e.name)) continue;
      if (!relBase && SKIP_NAMES.has(e.name)) continue;
      out.push({ full, rel, size: fs.statSync(full).size });
    }
  }
}

(async () => {
  const ref = await api('GET', `/repos/${REPO}/git/ref/heads/main`);
  const headSha = ref.object.sha;
  const commit = await api('GET', `/repos/${REPO}/git/commits/${headSha}`);
  const remoteTreeSha = commit.tree.sha;
  const remoteTree = await api('GET', `/repos/${REPO}/git/trees/${remoteTreeSha}?recursive=1`);
  const remote = new Map();
  const topDirs = new Set();
  for (const it of remoteTree.tree) {
    if (it.type === 'blob') {
      remote.set(it.path, it.sha);
      if (it.path.includes('/')) topDirs.add(it.path.split('/')[0]);
    }
  }
  // 顶层只推远端已经有过的目录，避免把运行时、依赖、打包产物带上去。
  const allowedTop = new Set([...topDirs].filter(d => !SKIP_DIRS.has(d)));

  const localAll = [];
  walk(ROOT, localAll, '');
  const local = localAll.filter(f => {
    const top = f.rel.includes('/') ? f.rel.split('/')[0] : '';
    if (!top) return true;                 // 根目录文件
    return allowedTop.has(top);
  });

  const add = [];
  const modify = [];
  const same = [];
  for (const f of local) {
    const buf = fs.readFileSync(f.full);
    const sha = blobSha(buf);
    f.sha = sha;
    f.buf = buf;
    const r = remote.get(f.rel);
    if (!r) add.push(f);
    else if (r !== sha) modify.push(f);
    else same.push(f);
  }
  const localSet = new Set(local.map(f => f.rel));
  const removed = [...remote.keys()].filter(p => allowedTop.has(p.split('/')[0]) || !p.includes('/')).filter(p => !localSet.has(p));

  const mb = arr => (arr.reduce((s, f) => s + f.size, 0) / 1048576).toFixed(2);
  console.log('远端最新提交 ' + headSha.slice(0, 8) + '，已跟踪文件 ' + remote.size + ' 个');
  console.log('本地待比较 ' + local.length + ' 个：新增 ' + add.length + '（' + mb(add) + 'MB）｜修改 ' + modify.length + '（' + mb(modify) + 'MB）｜未变 ' + same.length + '｜需删除 ' + removed.length);
  if (add.length) console.log('新增示例：' + add.slice(0, 12).map(f => f.rel).join('、'));
  if (modify.length) console.log('修改示例：' + modify.slice(0, 12).map(f => f.rel).join('、'));
  if (removed.length) console.log('删除示例：' + removed.slice(0, 12).join('、'));
  if (process.argv.includes('--full')) {
    if (add.length) console.log('\n[新增全部]\n' + add.map(f => '  + ' + f.rel).join('\n'));
    if (modify.length) console.log('\n[修改全部]\n' + modify.map(f => '  ~ ' + f.rel).join('\n'));
    if (removed.length) console.log('\n[远端有本地无]\n' + removed.map(p => '  - ' + p).join('\n'));
  }

  if (DRY) { console.log('\n[演练模式] 未真正提交'); return; }
  const changed = add.concat(modify);
  if (!changed.length && !removed.length) { console.log('没有变化，不需要提交'); return; }

  const entries = [];
  let done = 0;
  for (const f of changed) {
    const b = await api('POST', `/repos/${REPO}/git/blobs`, { content: f.buf.toString('base64'), encoding: 'base64' });
    entries.push({ path: f.rel, mode: '100644', type: 'blob', sha: b.sha });
    done++;
    if (done % 20 === 0) console.log('已上传 ' + done + '/' + changed.length);
  }
  // 远端还有、本地没有的文件默认保留，避免误删历史内容（如安卓工程目录）。
  // 确实要清理历史文件时再加 --allow-delete。
  if (process.argv.includes('--allow-delete')) {
    for (const p of removed) entries.push({ path: p, mode: '100644', type: 'blob', sha: null });
  }

  const newTree = await api('POST', `/repos/${REPO}/git/trees`, { base_tree: remoteTreeSha, tree: entries });
  const msg = process.env.GH_MSG || 'release 0.3.91: 动态网页兜底抓取（首次联网拉无头浏览器镜像，多加速站自动切换，设置页可开关/试抓）；容器预备自动补根证书；容器常备工具仍随包预置';
  const newCommit = await api('POST', `/repos/${REPO}/git/commits`, { message: msg, tree: newTree.sha, parents: [headSha] });
  await api('PATCH', `/repos/${REPO}/git/refs/heads/main`, { sha: newCommit.sha, force: false });
  console.log('已提交 ' + newCommit.sha.slice(0, 8) + '：' + msg);
})().catch(e => { console.error('失败：' + e.message); process.exit(1); });
