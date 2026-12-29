const path = 'D:/codeagent/pc/core/';
const research = require(path + 'research');
const base = Object.assign({}, require(path + 'settings-schema').DEFAULTS);
try { Object.assign(base, require('D:/codeagent/pc/../../AppData/Roaming/AICoder/settings.json')); } catch (e) {}
async function fetchText(url, timeout, headers) {
  const r = await fetch(url, { headers: Object.assign({ 'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 Chrome/120 Safari/537.36' }, headers || {}), signal: AbortSignal.timeout(Number(timeout) || 15000), redirect: 'follow' });
  return await r.text();
}
(async () => {
  const t0 = Date.now();
  const r = await research.collect('本地大模型 量化格式怎么选 对速度影响', { fetchText, settings: base, maxPages: 4, pages: 1, budget: 20000 });
  console.log('耗时 ' + (Date.now() - t0) + 'ms，命中 ' + (r.items || []).length + ' 条');
  (r.items || []).slice(0, 6).forEach((x, i) => console.log('  [' + (i + 1) + '] ' + String(x.title || '').slice(0, 46) + ' | ' + String(x.url || '').slice(0, 50)));
  if (r.issues && r.issues.length) console.log('问题：' + r.issues.join('；').slice(0, 200));
})();
