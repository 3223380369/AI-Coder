'use strict';
// 看沙盒到底走了容器还是本机，以及它实际执行的命令长什么样。
const fs = require('fs');
const path = require('path');
const settings = JSON.parse(fs.readFileSync(path.join(process.env.APPDATA, 'AICoder', 'settings.json'), 'utf8'));
const sandbox = require('../core/sandbox');
const runtimes = require('../core/runtimes');

(async () => {
  const cmd = process.argv.slice(2).join(' ') || 'python --version';
  const r = await sandbox.run(cmd, { workspace: 'D:\\codeagent\\tmp\\rt-verify', timeout: 40, settings, tool: 'probe' });
  console.log(JSON.stringify({
    cmd,
    ok: r.ok, code: r.code, mode: r.mode,
    plan: r.plan ? { use: r.plan.use, backend: r.plan.backend, image: r.plan.image, error: r.plan.error } : null,
    containerError: r.containerError || '',
    bins: runtimes.binDirs(settings).map(b => b.name + '=' + b.path),
    output: String(r.output || '').slice(0, 600),
  }, null, 2));
  process.exit(0);
})().catch(e => { console.log('fatal ' + (e && e.stack || e)); process.exit(1); });
