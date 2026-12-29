'use strict';
// 单独真跑 apk_build，看能不能从工程目录打出安装包。
const fs = require('fs');
const path = require('path');
const ROOT = 'D:/codeagent/pc';
const WS = 'D:/codeagent/smoke';

const base = Object.assign({}, require(path.join(ROOT, 'core', 'settings-schema')).DEFAULTS);
try { Object.assign(base, JSON.parse(fs.readFileSync(path.join(process.env.APPDATA || '', 'AICoder', 'settings.json'), 'utf8'))); } catch (e) {}
base.workspace = WS;
base.allowCodeExec = true;

const ctx = { workspace: WS, settings: base, runId: 'apk', fetchText: async () => '' };
const t0 = Date.now();
require(path.join(ROOT, 'tools', 'apk_build')).run({ task: 'assembleDebug', timeout_sec: 1500 }, ctx).then(r => {
  const ms = Date.now() - t0;
  console.log((r.ok ? '成功  ' : '失败  ') + Math.round(ms / 1000) + ' 秒');
  console.log(String(r.output || '').slice(0, 2500));
  fs.writeFileSync(path.join(WS, 'apk-build-result.json'), JSON.stringify({ ok: !!r.ok, ms, output: String(r.output || ''), files: r.files || [] }, null, 2), 'utf8');
}).catch(e => {
  console.log('抛异常：' + String(e && e.message || e));
});
