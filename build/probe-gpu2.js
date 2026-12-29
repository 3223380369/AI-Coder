const ep = require('D:/codeagent/pc/core/engine-packs.js');
const acts = ep.activate('cpu');
console.log('切回内置 CPU：' + JSON.stringify(acts));
const packs = ep.list({});
console.log('可选运行时包数：' + packs.length + '，其中：' + packs.map(p => p.id).join('、'));
try {
  const v = ep.activate('vulkan-b13412');
  console.log('激活 Vulkan 包（未下载的情况下）：' + JSON.stringify(v).slice(0, 160));
} catch (e) {
  console.log('激活 Vulkan 包报错（未下载）：' + e.message);
}
