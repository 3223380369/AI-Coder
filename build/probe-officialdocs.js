// 官方文档探测：最多探几个站点根、最多试几次，是否按设置收
const research = require('D:/codeagent/pc/core/research.js');
const gathered = [
  { url: 'https://electronjs.org/docs/latest', title: 'Electron 官方文档' },
  { url: 'https://vuejs.org/guide', title: 'Vue 官方指南' },
  { url: 'https://nodejs.org/api', title: 'Node 官方接口' },
  { url: 'https://react.dev/reference', title: 'React 参考' },
];
const page = '<html><head><title>Electron 官方文档 API reference</title></head><body>' +
  ('Electron 接口说明 文档 指南 帮助中心，这里是正文内容。'.repeat(80)) + '</body></html>';

async function runCfg(settings) {
  const urls = [];
  const fetchText = async (u) => { urls.push(u); return page; };
  const items = await research.officialDocsItems('electron 官方 文档 接口说明', gathered, fetchText, [], settings);
  return { urls, n: items.length };
}

(async () => {
  for (const s of [
    { researchOfficialRoots: 1, researchTries: 2 },
    { researchOfficialRoots: 3, researchTries: 40 },
  ]) {
    const r = await runCfg(s);
    const roots = new Set(r.urls.map(u => u.replace(/^https:\/\//, '').split('/')[0]));
    console.log('站点根上限 ' + s.researchOfficialRoots + '、尝试上限 ' + s.researchTries + ' → 探了 ' + r.urls.length + ' 个地址，覆盖站点 ' + roots.size + ' 个');
  }
})();

