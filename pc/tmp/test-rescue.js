// 兜底逻辑三个分支：开关关 / 正文已够 / 真替换
const store = require('../core/store');
store.init({ getPath: () => process.env.APPDATA });
const rf = require('../core/render-fetch');

(async () => {
  const base = store.getSettings();
  const url = 'https://quotes.toscrape.com/js/';

  const off = Object.assign({}, base, { renderFetchEnabled: false });
  console.log('1) 开关关：' + JSON.stringify(await rf.rescue(url, '', { settings: off })));

  const on = Object.assign({}, base, { renderFetchEnabled: true, renderFetchMinChars: 600 });
  const long = 'x'.repeat(900);
  console.log('2) 正文已够：' + JSON.stringify(await rf.rescue(url, long, { settings: on })));

  const r3 = await rf.rescue(url, '', { settings: on });
  console.log('3) 真替换：ok=' + r3.ok + ' 原字数=' + r3.from + ' 新字数=' + (r3.text || '').length);
  console.log('   正文开头：' + String(r3.text || '').slice(0, 80).replace(/\n/g, ' '));

  const r4 = await rf.rescue(url, 'a'.repeat(580), { settings: Object.assign({}, on, { renderFetchMinChars: 600 }) });
  console.log('4) 原文 580 字、阈值 600、渲染 1600 字 → 替换=' + r4.ok + '（比原来长 ' + (r4.ok ? (r4.text.length / 580).toFixed(2) : '-') + ' 倍）');
})().catch(e => { console.error('异常：' + (e && e.stack || e)); process.exit(1); });
