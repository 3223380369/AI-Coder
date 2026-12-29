'use strict';
// 把资源包作为发布附件上传（只在需要时传一次，不随每个版本重复传）
// 用法：node tmp/gh-release.js --tag v0.3.91 --file "D:\codeagent\release\xxx.zip" --label "容器底座"
const fs = require('fs');
const path = require('path');
const https = require('https');

const TOKEN = process.env.GH_TOKEN || '';
const OWNER = '3223380369';
const REPO = 'AI-Coder';

function arg(name, def) {
  const i = process.argv.indexOf('--' + name);
  return i > 0 && process.argv[i + 1] ? process.argv[i + 1] : def;
}

function api(method, host, p, body, headers) {
  return new Promise((resolve, reject) => {
    const data = body ? Buffer.from(JSON.stringify(body)) : null;
    const req = https.request({
      host, path: p, method,
      headers: Object.assign({
        'User-Agent': 'aicoder-release',
        Authorization: 'Bearer ' + TOKEN,
        Accept: 'application/vnd.github+json',
        'Content-Type': 'application/json',
        'Content-Length': data ? data.length : 0,
      }, headers || {}),
    }, res => {
      let buf = '';
      res.setEncoding('utf8');
      res.on('data', d => { buf += d; });
      res.on('end', () => {
        let json = null;
        try { json = buf ? JSON.parse(buf) : null; } catch (_) {}
        if (res.statusCode >= 200 && res.statusCode < 300) return resolve(json);
        reject(new Error('HTTP ' + res.statusCode + ' ' + String(buf).slice(0, 400)));
      });
    });
    req.on('error', reject);
    if (data) req.write(data);
    req.end();
  });
}

function upload(file, uploadUrl, name) {
  return new Promise((resolve, reject) => {
    const size = fs.statSync(file).size;
    const u = new URL(uploadUrl + '?name=' + encodeURIComponent(name));
    const req = https.request({
      host: u.host,
      path: u.pathname + u.search,
      method: 'POST',
      headers: {
        'User-Agent': 'aicoder-release',
        Authorization: 'Bearer ' + TOKEN,
        Accept: 'application/vnd.github+json',
        'Content-Type': 'application/octet-stream',
        'Content-Length': size,
      },
      timeout: 0,
    }, res => {
      let buf = '';
      res.setEncoding('utf8');
      res.on('data', d => { buf += d; });
      res.on('end', () => {
        if (res.statusCode >= 200 && res.statusCode < 300) {
          try { resolve(JSON.parse(buf)); } catch (e) { reject(e); }
        } else reject(new Error('HTTP ' + res.statusCode + ' ' + String(buf).slice(0, 300)));
      });
    });
    req.on('error', reject);
    const rs = fs.createReadStream(file);
    rs.on('error', reject);
    let sent = 0;
    let last = 0;
    rs.on('data', d => {
      sent += d.length;
      const pct = Math.floor(sent / size * 100);
      if (pct >= last + 10) { last = pct - pct % 10; console.log('  已上传 ' + last + '%（' + (sent / 1048576).toFixed(1) + ' / ' + (size / 1048576).toFixed(1) + ' MB）'); }
    });
    rs.pipe(req);
  });
}

(async () => {
  const tag = arg('tag', 'v0.3.91');
  const file = arg('file', '');
  const label = arg('label', path.basename(file));
  // 远端附件名只认 ASCII，中文会被吃成点号，所以默认用英文名上传。
  const upName = arg('name', path.basename(file));
  const delId = arg('delete-id', '');
  if (!TOKEN) throw new Error('缺少令牌');
  if (!file || !fs.existsSync(file)) throw new Error('文件不存在：' + file);

  let rel = null;
  try { rel = await api('GET', 'api.github.com', `/repos/${OWNER}/${REPO}/releases/tags/${tag}`); } catch (e) {
    if (!/404/.test(e.message)) throw e;
  }
  if (!rel) {
    console.log('创建发布 ' + tag);
    rel = await api('POST', 'api.github.com', `/repos/${OWNER}/${REPO}/releases`, {
      tag_name: tag,
      name: 'AI 码匠 ' + tag.replace(/^v/, ''),
      body: '源码重建所需的资源包：容器底座（子系统镜像、容器引擎、离线工具包）、运行时（本地推理库、Python/Node 运行时、音视频组件）。单文件版程序已内置这些内容，用单文件版无需下载。',
      draft: false,
      prerelease: false,
    });
  } else {
    console.log('发布已存在：' + rel.tag_name + '（id=' + rel.id + '）');
  }
  const exist = (rel.assets || []).find(a => a.name === upName);
  if (exist) { console.log('附件已存在，跳过：' + exist.name + '（' + (exist.size / 1048576).toFixed(1) + ' MB）'); return; }

  if (delId) {
    await api('DELETE', 'api.github.com', `/repos/${OWNER}/${REPO}/releases/assets/${delId}`);
    console.log('已删掉旧附件 id=' + delId);
  }

  console.log('开始上传「' + label + '」' + upName + '（' + (fs.statSync(file).size / 1048576).toFixed(1) + ' MB）');
  const t0 = Date.now();
  const asset = await upload(file, rel.upload_url.replace('{?name,label}', ''), upName);
  console.log('上传完成：' + asset.name + '，' + (asset.size / 1048576).toFixed(1) + ' MB，用时 ' + Math.round((Date.now() - t0) / 1000) + ' 秒');
  console.log('下载地址：' + asset.browser_download_url);
})().catch(e => { console.error('失败：' + e.message); process.exit(1); });
