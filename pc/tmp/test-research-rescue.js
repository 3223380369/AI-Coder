// 真跑一次研究：看兜底是否被触发并写进问题清单
process.env.APPDATA = process.env.APPDATA || 'C:\\Users\\Administrator\\AppData\\Roaming';
const https = require('https');
const http = require('http');
const store = require('../core/store');
store.init({ getPath: () => process.env.APPDATA });
const research = require('../core/research');

function fetchText(url, maxChars) {
  return new Promise((resolve, reject) => {
    const mod = /^https:/i.test(url) ? https : http;
    const req = mod.get(url, {
      headers: {
        'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0 Safari/537.36',
        'Accept-Language': 'zh-CN,zh;q=0.9,en;q=0.8',
      },
      timeout: 20000,
    }, res => {
      if (res.statusCode >= 300 && res.statusCode < 400 && res.headers.location) {
        res.resume();
        return resolve(fetchText(new URL(res.headers.location, url).toString(), maxChars));
      }
      let buf = '';
      res.setEncoding('utf8');
      res.on('data', d => { if (buf.length < (maxChars || 400000)) buf += d; });
      res.on('end', () => resolve(buf));
    });
    req.on('timeout', () => { req.destroy(new Error('超时')); });
    req.on('error', reject);
  });
}

(async () => {
  const s = store.getSettings();
  s.renderFetchEnabled = true;
  const force = process.argv.includes('--force');
  s.renderFetchMinChars = force ? 99999 : 600;
  s.searchSources = ['bing'];
  s.searchPages = 1;
  console.log('阈值=' + s.renderFetchMinChars + '，开关=' + s.renderFetchEnabled);

  const t0 = Date.now();
  const r = await research.collect('lightpanda browser 是什么', {
    settings: s, sources: ['bing'], pages: 1, maxPages: 3, fetchText, budget: 120000,
  });
  console.log('耗时=' + Math.round((Date.now() - t0) / 1000) + ' 秒');
  console.log('条目数=' + (r.items || []).length);
  const hit = (r.ledger.issues || []).filter(x => /无头浏览器|兜底/.test(x));
  console.log('兜底相关记录 ' + hit.length + ' 条：');
  for (const h of hit) console.log('  - ' + h);
  const others = (r.ledger.issues || []).filter(x => !/无头浏览器|兜底/.test(x));
  if (others.length) { console.log('其它记录：'); for (const o of others.slice(0, 6)) console.log('  · ' + o); }
  console.log('\n首条正文前 120 字：' + String((r.items[0] && r.items[0].text) || '').replace(/\s+/g, ' ').slice(0, 120));
})().catch(e => { console.error('异常：' + (e && e.stack || e)); process.exit(1); });
