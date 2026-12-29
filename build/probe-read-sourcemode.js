// 证明“真实检索入口会读这个设置”：给设置对象套一层记录器，跑一次 collect，看它到底读了哪些键
const path = 'D:/codeagent/pc/core/research.js';
const schemaPath = 'D:/codeagent/pc/core/settings-schema.js';
const research = require(path);
const schema = require(schemaPath);
const base = typeof schema.defaults === 'function' ? schema.defaults() : (schema.DEFAULTS || {});

const readKeys = new Set();
const settings = new Proxy(Object.assign({}, base, { researchSourceMode: 'any' }), {
  get(t, k) {
    if (typeof k === 'string') readKeys.add(k);
    return t[k];
  },
});

(async () => {
  const r = await research.collect('测试一下检索入口', {
    settings,
    sources: [],
    fetchText: async () => '<html><body><p>空页</p></body></html>',
  });
  console.log('这轮检索拿到 ' + (r.items ? r.items.length : 0) + ' 条结果');
  console.log('是否读到 researchSourceMode：' + (readKeys.has('researchSourceMode') ? '读到了' : '没读到'));
})();
