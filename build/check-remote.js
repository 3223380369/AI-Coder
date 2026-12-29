'use strict';
// 检查远端仓库里 settings.json 是否泄露了令牌等敏感值
const https = require('https');
const t = process.env.GH_TOKEN || '';
const path = '/repos/3223380369/AI-Coder/contents/settings.json';

const req = https.request({
  hostname: 'api.github.com', path, method: 'GET',
  headers: { Authorization: 'Bearer ' + t, 'User-Agent': 'check', Accept: 'application/vnd.github+json' },
}, (res) => {
  let s = '';
  res.on('data', (d) => { s += d; });
  res.on('end', () => {
    if (res.statusCode >= 400) { console.log('拉取失败，状态 ' + res.statusCode + '：' + s.slice(0, 200)); return; }
    const j = JSON.parse(s);
    if (!j.content) { console.log('文件里没有内容字段'); return; }
    const txt = Buffer.from(j.content, 'base64').toString('utf8');
    console.log('远端文件大小 ' + txt.length + ' 字符');
    ['githubToken', 'apiToken', 'searxngUrl', 'rerankUrl', 'searchApiKey'].forEach((k) => {
      const re = new RegExp('"' + k + '"\\s*:\\s*"([^"]*)"');
      const m = txt.match(re);
      if (m) console.log(k + ' -> ' + (m[1] ? '有值，长度 ' + m[1].length : '空'));
    });
  });
});
req.on('error', (e) => console.log('请求出错：' + e.message));
req.end();
