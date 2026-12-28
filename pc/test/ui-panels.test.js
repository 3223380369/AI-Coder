'use strict';

const assert = require('assert');
const path = require('path');
const registerPanelsIpc = require('../main/ipc/panels');

let handler = null;
let syncHandler = null;
registerPanelsIpc({
  ipcMain: {
    handle(channel, fn) {
      assert.strictEqual(channel, 'ui:panels');
      handler = fn;
    },
    on(channel, fn) {
      assert.strictEqual(channel, 'ui:panelsSync');
      syncHandler = fn;
    },
  },
  root: path.join(__dirname, '..'),
});

assert.strictEqual(typeof handler, 'function', '必须注册 ui:panels');
const result = handler({});
assert.strictEqual(result.ok, true, '面板必须能读取：' + result.error);
const syncEvent = {};
assert.strictEqual(typeof syncHandler, 'function', '必须注册 ui:panelsSync');
syncHandler(syncEvent);
assert.deepStrictEqual(syncEvent.returnValue, result, '同步通道与异步通道必须返回同一份缓存');
assert.deepStrictEqual(Object.keys(result.panels).sort(), ['data', 'model', 'runtime']);

const all = [result.panels.model, result.panels.runtime, result.panels.data].join('\n');
for (const id of ['setChatModel', 'setEmbedModel', 'setPort', 'engineList', 'setEngine', 'setWorkspace', 'kbList', 'aboutVer']) {
  assert.ok(all.includes('id="' + id + '"'), '面板缺少 #' + id);
}
assert.ok(!all.includes('{{'), '面板不应包含未替换的模板占位符');
console.log('ui panels checks passed');
