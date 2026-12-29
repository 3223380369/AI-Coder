// 诊断：GitHub 这条通道到底捞回来什么，为什么界面里拿不到版本号
'use strict';
const path = require('path');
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

const fs = require('fs');
const settingsPath = process.env.APPDATA + '/AICoder/settings.json';
const s = JSON.parse(fs.readFileSync(settingsPath, 'utf8'));

(async () => {
  const q = process.argv[2] || 'GitHub 上羊驼那个开源项目 llama.cpp 现在最新版本是多少';
  console.log('问题：' + q);
  console.log('token 前 12 位：' + String(s.githubToken || '').slice(0, 12) + '  长度=' + String(s.githubToken || '').length);

  // 1. 直接打 GitHub 接口，看 token 还能不能用
  for (const url of ['https://api.github.com/repos/ggml-org/llama.cpp/releases/latest', 'https://api.github.com/rate_limit']) {
    try {
      const h = { Accept: 'application/vnd.github+json' };
      if (s.githubToken) h.Authorization = 'Bearer ' + s.githubToken;
      const t = await fetchText(url, 12000, h);
      const o = JSON.parse(t);
      if (o.tag_name) console.log('[接口] ' + url + ' -> tag=' + o.tag_name);
      else if (o.rate) console.log('[接口] ' + url + ' -> 限流剩余 core=' + o.rate.remaining + '/' + o.rate.limit);
    } catch (e) {
      console.log('[接口失败] ' + url + ' -> ' + e.message);
    }
  }

  // 2. 走完整 collect，看 GitHub 通道回来的原始条目
  const out = await R.collect(q, {
    fetchText,
    settings: s,
    sources: s.searchSources,
    page: 1,
  });
  console.log('\n总条数：' + out.items.length);
  out.items.forEach((it, i) => {
    console.log(`\n[${i + 1}] 来源=${it.source} 官方=${it.official || false}`);
    console.log('    标题：' + String(it.title || '').slice(0, 120));
    console.log('    链接：' + String(it.url || '').slice(0, 110));
    console.log('    摘要：' + String(it.snippet || '').replace(/\n/g, ' ').slice(0, 260));
  });
  console.log('\n通道体检：');
  console.log(JSON.stringify(out.ledger && out.ledger.sources, null, 2));
  console.log('问题：' + JSON.stringify(out.issues || []));
})().catch((e) => { console.log('出错：' + e.message); });
