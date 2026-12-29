const tool=require('D:/codeagent/pc/tools/image_generate.js');
const store=require('D:/codeagent/pc/core/store.js');
console.log('工具加载完成');
const base=store.getSettingsPlain?store.getSettingsPlain():store.getSettings();
console.log('设置条数 '+Object.keys(base).length+'，图片引擎='+(base.imageEngine||'(空)')+'，在线兜底='+base.imageFallback);
process.exit(0);
