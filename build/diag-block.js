// 看模型实际拿到的资料文本长什么样（是否把带版本号的那条截掉了）
'use strict';
const path = require('path');
const fs = require('fs');
const PC = 'D:/codeagent/pc';
const R = require(path.join(PC, 'core/research.js'));

const fetchText = async (u, t, h) => {
  const c = new AbortController();
  const tm = setTimeout(() => c.abort(), t || 12000);
  try {
    const r = await fetch(u, {
      headers: Object.assign({ 'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 Chrome/131.0 Safari/537.36', 'Accept-Language': 'zh-CN,zh;q=0.9' }, h || {}),
      signal: c.signal, redirect: 'follow',
    });
    if (!r.ok) throw new Error('HTTP ' + r.status);
    const b = Buffer.from(await r.arrayBuffer());
    const ct = (r.headers.get('content-type') || '').toLowerCase();
    return /gbk|gb2312/.test(ct) ? new TextDecoder('gbk').decode(b) : b.toString('utf8');
  } finally { clearTimeout(tm); }
};

const s = JSON.parse(fs.readFileSync(process.env.APPDATA + '/AICoder/settings.json', 'utf8'));

(async () => {
  const q = process.argv[2] || 'GitHub 上羊驼那个开源项目 llama.cpp 现在最新版本是多少';
  const out = await R.collect(q, { fetchText, settings: s, sources: s.searchSources, page: 1 });
  const block = R.sourceBlock(out.items, { maxCharsPerItem: 1200, maxBytes: Math.round(16384 * 0.85) });
  console.log('资料条数：' + out.items.length + '  资料块字数：' + block.length);
  console.log('===== 下面是模型真正看到的资料 =====');
  console.log(block);
  console.log('===== 结束 =====');
})().catch((e) => console.log('出错：' + e.message));
