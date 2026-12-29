// 兜底浏览器：状态 -> 确保镜像 -> 真抓一页
process.env.APPDATA = process.env.APPDATA || 'C:\\Users\\Administrator\\AppData\\Roaming';
const store = require('../core/store');
store.init({ getPath: () => process.env.APPDATA });
const rf = require('../core/render-fetch');

(async () => {
  const s = store.getSettings();
  s.renderFetchEnabled = true;

  console.log('=== 1. 后端探测 ===');
  const st0 = await rf.status(s);
  console.log(JSON.stringify(st0, null, 2));

  console.log('\n=== 2. 确保镜像 ===');
  const pull = await rf.ensureImage(s, m => console.log('[进度] ' + m));
  console.log('拉取结果=' + JSON.stringify(pull, null, 2));

  console.log('\n=== 3. 抓取依赖脚本渲染的页面 ===');
  const t0 = Date.now();
  const page = await rf.fetchPage('https://quotes.toscrape.com/js/', { settings: s, force: true });
  console.log('耗时=' + (Date.now() - t0) + 'ms');
  console.log('ok=' + page.ok + ' 字数=' + String(page.text || '').length);
  if (page.error) console.log('错误=' + page.error);
  console.log('正文前 500 字：\n' + String(page.text || '').slice(0, 500));

  console.log('\n=== 4. status 复查 ===');
  console.log(JSON.stringify(await rf.status(s), null, 2));
})().catch(e => { console.error('异常：' + (e && e.stack || e)); process.exit(1); });
