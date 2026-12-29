const fs = require('fs');
const ROOT = 'D:/codeagent/pc';
const { DEFAULTS } = require(ROOT + '/core/settings-schema');
let s = Object.assign({}, DEFAULTS);
try { Object.assign(s, JSON.parse(fs.readFileSync(process.env.APPDATA + '/AICoder/settings.json', 'utf8'))); } catch (e) {}
const aux = require(ROOT + '/core/auxmodel');
const t = Date.now();
aux.translateText('今天天气很好', 'English', s).then(r => {
  console.log('耗时 ' + (Date.now() - t) + ' ms');
  console.log('结果：' + String(r).slice(0, 300));
  process.exit(0);
}).catch(e => {
  console.log('失败 ' + (Date.now() - t) + ' ms：' + (e && e.message));
  process.exit(1);
});
