'use strict';
const store = require('../core/store');
const t = require('../tools/sandbox_repair');
(async () => {
  const r = await t.run({}, { settings: store.getSettings() });
  console.log('结果：' + (r.ok ? '通过' : '未通过'));
  console.log(r.output);
})();
