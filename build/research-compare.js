// 真实联网对比：同一个问题，分别用“一手优先”和“不限来源”跑一遍检索，看证据里到底差在哪
const fs = require('fs');
const research = require('D:/codeagent/pc/core/research.js');

const userSettings = JSON.parse(fs.readFileSync(process.env.APPDATA + '/AICoder/settings.json', 'utf8'));

// 重排模型没在跑就别等它超时，避免把时间耗在等待上
const base = Object.assign({}, userSettings, { rerankModel: '', rerankUrl: '', githubToken: userSettings.githubToken || '' });

const query = process.argv[2] || 'Windows 上 llama.cpp 用 Vulkan 编译报错 怎么解决';

// 跟程序里一样的取网页函数：超时中止、带浏览器标识
async function fetchText(url, timeout, headers) {
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), timeout || 22000);
  try {
    const r = await fetch(url, {
      headers: Object.assign({
        'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 Chrome/131.0 Safari/537.36',
        'Accept-Language': 'zh-CN,zh;q=0.9,en;q=0.6',
      }, headers || {}),
      signal: ctrl.signal,
      redirect: 'follow',
    });
    if (!r.ok) throw new Error('HTTP ' + r.status);
    const ct = (r.headers.get('content-type') || '').toLowerCase();
    if (/application\/pdf/.test(ct)) return '[PDF 链接，未直接解析]';
    return await r.text();
  } finally { clearTimeout(timer); }
}

async function run(mode) {
  const t0 = Date.now();
  const r = await research.collect(query, {
    settings: Object.assign({}, base, { researchSourceMode: mode }),
    fetchText,
    pages: 1,
    maxPages: 6,
    maxResults: 8,
  });
  const items = (r.items || []).map((it) => ({
    url: it.url,
    title: it.title,
    source: it.source,
    转述站: research.isContentFarm(it.url),
  }));
  return { mode, 用时秒: Math.round((Date.now() - t0) / 1000), 条数: items.length, items, 提示: r.issues || (r.ledger && r.ledger.issues) || [] };
}

(async () => {
  const out = { 问题: query, 通道: base.searchSources, 结果: [] };
  for (const mode of ['preferPrimary', 'any']) {
    const one = await run(mode);
    out.结果.push(one);
    console.log('【' + (mode === 'any' ? '不限来源' : '一手优先') + '】' + one.用时秒 + ' 秒，拿到 ' + one.条数 + ' 条');
    one.items.forEach((it, i) => console.log('   ' + (i + 1) + '. ' + (it.转述站 ? '[转述站] ' : '') + it.url));
    if (one.提示 && one.提示.length) console.log('   提示：' + one.提示.slice(0, 3).join('；'));
  }
  fs.writeFileSync('D:/codeagent/build/research-compare.json', JSON.stringify(out, null, 2), 'utf8');
  console.log('明细已存 D:/codeagent/build/research-compare.json');
})().catch((e) => { console.log('失败：' + e.message); process.exit(1); });
