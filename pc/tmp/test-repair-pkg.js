'use strict';
// 纯 node 下没有 Electron 的 app 对象，用 APPDATA 顶上，保证读到真实设置。
const store = require('../core/store');
store.init({ getPath: () => process.env.APPDATA });

const t = require('../tools/sandbox_repair');
(async () => {
  const r = await t.run({ packages: ['jq'] }, { settings: store.getSettings() });
  console.log('结果：' + (r.ok ? '通过' : '未通过'));
  console.log(r.output);
})();
