process.env.APPDATA = process.env.APPDATA || 'C:\\Users\\Administrator\\AppData\\Roaming';
const store = require('../core/store');
store.init({ getPath: () => process.env.APPDATA });
const t = require('../tools/sandbox_doctor');
const settings = store.getSettings();
t.run({}, { settings, workspace: 'D:\\codeagent\\tmp\\p0-043-bridge' })
  .then(r => {
    const lines = String(r.output || '').split('\n');
    console.log(lines.slice(0, 4).join('\n'));
    const hit = lines.filter(l => /Python|Node|容器执行/.test(l));
    console.log('\n关键行：\n' + hit.join('\n'));
  })
  .catch(e => { console.error('异常：' + e.message); process.exit(1); });
