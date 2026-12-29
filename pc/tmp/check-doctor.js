'use strict';
// 直接调用环境体检工具，确认它会把“容器里没有、靠回落本机”说出来。
const fs = require('fs');
const path = require('path');
const settings = JSON.parse(fs.readFileSync(path.join(process.env.APPDATA, 'AICoder', 'settings.json'), 'utf8'));
const t = require('../tools/sandbox_doctor');
t.run({}, { settings, workspace: 'D:\\codeagent\\tmp\\p0-043-bridge' }).then(r => {
  const o = String(r.output || '');
  const i = o.indexOf('沙盒实测');
  console.log(i >= 0 ? o.slice(i, i + 260) : '没有沙盒实测行');
  process.exit(0);
}).catch(e => { console.log('fatal ' + ((e && e.message) || e)); process.exit(1); });
