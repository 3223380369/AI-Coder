'use strict';
// 诊断：本机各搜索通道对同一查询到底返回什么。
const engines = require('D:/codeagent/pc/core/research-engines.js');
const research = require('D:/codeagent/pc/core/research.js');

async function fetchText(url, timeout) {
  const ctrl = new AbortController();
  const t = setTimeout(() => ctrl.abort(), timeout || 15000);
  try {
    const r = await fetch(url, {
      headers: {
        'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0 Safari/537.36',
        'Accept-Language': 'zh-CN,zh;q=0.9,en;q=0.6',
      },
      signal: ctrl.signal, redirect: 'follow',
    });
    if (!r.ok) throw new Error('HTTP ' + r.status);
    const buf = Buffer.from(await r.arrayBuffer());
    const ct = (r.headers.get('content-type') || '').toLowerCase();
    if (/gbk|gb2312|gb18030/.test(ct)) return new TextDecoder('gbk').decode(buf);
    return buf.toString('utf8');
  } finally { clearTimeout(t); }
}

(async () => {
  const q = 'llama.cpp 最新版本';
  for (const s of ['bing', 'so', 'ddg']) {
    const t0 = Date.now();
    try {
      const list = await research.searchSource(s, q, 1, { fetchText, settings: {} });
      console.log('\n### ' + s + '  ' + (Date.now() - t0) + 'ms  ' + list.length + ' 条');
      list.slice(0, 5).forEach((it, i) => console.log('  [' + (i + 1) + '] ' + String(it.title || '').slice(0, 60) + ' | ' + String(it.url || '').slice(0, 70)));
    } catch (e) {
      console.log('\n### ' + s + ' 失败：' + e.message);
    }
  }
})();
