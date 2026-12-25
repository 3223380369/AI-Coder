'use strict';

// 版本检查：只负责“查一下有没有新版”，查到了如实告诉用户。
// 不偷偷下载、不偷偷安装，也不会因为查不到就编一个版本号出来。
const https = require('https');

const REPO = '3223380369/AI-Coder';

function verParts(v) {
  const s = String(v || '').trim().replace(/^v/i, '').split(/[-+ ]/)[0];
  const p = s.split('.').map((n) => {
    const k = parseInt(n, 10);
    return Number.isFinite(k) ? k : 0;
  });
  while (p.length < 3) p.push(0);
  return p.slice(0, 4);
}

/** 比大小：左边新返回 1，一样返回 0，左边旧返回 -1。只按数字段比，不管后缀。 */
function compareVer(a, b) {
  const A = verParts(a);
  const B = verParts(b);
  const n = Math.max(A.length, B.length);
  for (let i = 0; i < n; i++) {
    const x = A[i] || 0;
    const y = B[i] || 0;
    if (x !== y) return x > y ? 1 : -1;
  }
  return 0;
}

function getJson(url, timeoutMs) {
  return new Promise((resolve, reject) => {
    let done = false;
    const fail = (e) => { if (!done) { done = true; reject(e); } };
    const ok = (d) => { if (!done) { done = true; resolve(d); } };
    const req = https.get(url, {
      headers: { 'user-agent': 'AICoder-Desktop', accept: 'application/vnd.github+json' },
      timeout: timeoutMs || 8000,
    }, (res) => {
      if (res.statusCode >= 300 && res.statusCode < 400 && res.headers.location) {
        res.resume();
        getJson(res.headers.location, timeoutMs).then(ok, fail);
        return;
      }
      if (res.statusCode !== 200) {
        res.resume();
        fail(new Error('服务器回了 ' + res.statusCode));
        return;
      }
      let buf = '';
      res.setEncoding('utf8');
      res.on('data', (d) => {
        buf += d;
        if (buf.length > 400000) { req.destroy(); fail(new Error('返回内容过大')); }
      });
      res.on('end', () => {
        try { ok(JSON.parse(buf)); } catch (e) { fail(new Error('返回的不是正常数据')); }
      });
      res.on('error', fail);
    });
    req.on('timeout', () => { req.destroy(); fail(new Error('连接超时')); });
    req.on('error', fail);
  });
}

/**
 * 查最新版本。
 * 发布页和仓库里的版本号都查一遍，取更新那个——只查发布页会漏掉“发了版但没打标签”的新提交，
 * 只查仓库又会被还没合主线的东西干扰。
 * 两边都查不到就诚实返回失败原因，不猜一个版本号出来。
 */
async function check(opts) {
  const o = opts || {};
  const current = String(o.current || '').trim() || '0.0.0';
  const repo = o.repo || REPO;
  const notes = [];
  const found = [];

  try {
    const r = await getJson('https://api.github.com/repos/' + repo + '/releases/latest', o.timeoutMs);
    if (r && r.tag_name) {
      found.push({
        latest: String(r.tag_name).replace(/^v/i, ''),
        url: r.html_url || ('https://github.com/' + repo + '/releases'),
        source: '发布页',
      });
    }
  } catch (e) {
    notes.push('发布页没查到：' + String((e && e.message) || e));
  }

  try {
    const r2 = await getJson('https://api.github.com/repos/' + repo + '/contents/package.json', o.timeoutMs);
    const raw = r2 && r2.content ? Buffer.from(String(r2.content), 'base64').toString('utf8') : '';
    const pkg = raw ? JSON.parse(raw) : null;
    if (pkg && pkg.version) {
      found.push({ latest: String(pkg.version), url: 'https://github.com/' + repo + '/releases', source: '仓库版本号' });
    }
  } catch (e) {
    notes.push('仓库版本号没查到：' + String((e && e.message) || e));
  }

  if (!found.length) {
    try {
      const r3 = await getJson('https://raw.githubusercontent.com/' + repo + '/main/package.json', o.timeoutMs);
      if (r3 && r3.version) {
        found.push({ latest: String(r3.version), url: 'https://github.com/' + repo + '/releases', source: '仓库版本号（备用地址）' });
      }
    } catch (e) {
      notes.push('备用地址也没查到：' + String((e && e.message) || e));
    }
  }

  if (!found.length) {
    return { ok: false, current, error: '没连上更新服务器，暂时查不到最新版本。', notes };
  }

  found.sort((a, b) => compareVer(b.latest, a.latest));
  const best = found[0];
  const cmp = compareVer(best.latest, current);
  return {
    ok: true,
    current,
    latest: best.latest,
    newer: cmp > 0,
    same: cmp === 0,
    older: cmp < 0,
    url: best.url,
    source: best.source,
    sources: found.map((x) => x.source + ' ' + x.latest),
    notes,
  };
}

module.exports = { check, compareVer, verParts, REPO, _test: { compareVer, verParts } };
