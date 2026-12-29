'use strict';
// 以便携实例的身份（resourcesPath 指向便携目录）真实跑一次沙盒，看是否容器内原生可用。
// 用法：node tmp\probe-portable.js [某份 resources\app 的完整路径]
const fs = require('fs');
const path = require('path');
const portApp = process.argv[2] || 'C:\\Users\\Administrator\\AppData\\Local\\Temp\\3NjIOswS6iQn8RZHFvKPFO2kcS5\\resources\\app';
process.resourcesPath = path.dirname(portApp);
const settings = JSON.parse(fs.readFileSync(path.join(process.env.APPDATA, 'AICoder', 'settings.json'), 'utf8'));
const sandbox = require(path.join(portApp, 'core', 'sandbox.js'));
const runtimes = require(path.join(portApp, 'core', 'runtimes.js'));

(async () => {
  const ws = 'D:\\codeagent\\tmp\\rt-verify';
  console.log('portApp=' + portApp);
  for (const cmd of ['python3 --version', 'node --version']) {
    const r = await sandbox.run(cmd, { workspace: ws, timeout: 60, settings, tool: 'probe' });
    console.log(JSON.stringify({
      cmd, ok: r.ok, code: r.code, mode: r.mode,
      containerError: String(r.containerError || '').slice(0, 200),
      output: String(r.output || '').slice(0, 120),
    }));
  }
  console.log('linux bins=' + JSON.stringify(runtimes.binDirs(settings, 'linux').map(b => b.path)));
  process.exit(0);
})().catch(e => { console.log('fatal ' + (e && e.stack || e)); process.exit(1); });
