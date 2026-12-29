// 验证：开关开着、镜像不存在时，抓页会自己先去拉（首次联网拉取），失败也要说清原因
const store = require('../core/store');
store.init({ getPath: () => process.env.APPDATA });
const rf = require('../core/render-fetch');

(async () => {
  const s = Object.assign({}, store.getSettings(), {
    renderFetchEnabled: true,
    renderFetchImage: 'lightpanda/browser:notexist',
    renderFetchTimeoutSec: 60,
  });
  const t0 = Date.now();
  const r = await rf.fetchPage('https://example.com', { settings: s });
  console.log('耗时=' + Math.round((Date.now() - t0) / 1000) + ' 秒');
  console.log('结果=' + JSON.stringify({ ok: r.ok, error: r.error }).slice(0, 400));
})().catch(e => { console.error('异常：' + (e && e.stack || e)); process.exit(1); });
