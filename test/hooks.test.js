'use strict';

const assert = require('assert');
const fs = require('fs');
const os = require('os');
const path = require('path');
const hooks = require('../core/hooks');

const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'aih-hooks-'));
fs.writeFileSync(path.join(dir, 'deny.js'), "process.stderr.write('blocked-by-test');\nprocess.exit(2);\n");
fs.writeFileSync(path.join(dir, 'allow.js'), "console.log(JSON.stringify({decision:'allow'}));\n");
fs.writeFileSync(path.join(dir, 'stop.js'), "process.stderr.write('need-more-work');\nprocess.exit(2);\n");
fs.writeFileSync(path.join(dir, 'hooks.json'), JSON.stringify({
  hooks: {
    PreToolUse: [
      { matcher: 'run_code|edit_file', command: 'node deny.js', timeout_sec: 10 },
      { matcher: 'read_file', command: 'node allow.js', timeout_sec: 10 },
    ],
    PostToolUse: [{ matcher: 'read_file', command: 'node allow.js', timeout_sec: 10 }],
    Stop: [{ command: 'node stop.js', timeout_sec: 10 }],
  },
}, null, 2));

(async () => {
  const blocked = await hooks.beforeTool('run_code', { code: 'x' }, { workspace: dir });
  assert.strictEqual(blocked.blocked, true);
  assert.match(blocked.reason, /blocked-by-test/);

  const allowed = await hooks.beforeTool('read_file', { path: 'a.txt' }, { workspace: dir });
  assert.strictEqual(allowed.blocked, false);

  const unmatched = await hooks.beforeTool('write_file', { path: 'a.txt' }, { workspace: dir });
  assert.strictEqual(unmatched.blocked, false);

  const post = await hooks.afterTool('read_file', { path: 'a.txt' }, { ok: true, output: 'ok' }, { workspace: dir });
  assert.strictEqual(post.blocked, false);

  const stop = await hooks.stop({ task: 'demo', changed: [] }, { workspace: dir });
  assert.strictEqual(stop.blocked, true);
  assert.match(stop.reason, /need-more-work/);

  fs.writeFileSync(path.join(dir, 'hooks.json'), '{ bad json');
  const broken = await hooks.beforeTool('read_file', {}, { workspace: dir });
  assert.strictEqual(broken.blocked, true);
  assert.match(broken.reason, /解析失败/);

  fs.rmSync(dir, { recursive: true, force: true });
  console.log('hooks ok');
})().catch(e => {
  try { fs.rmSync(dir, { recursive: true, force: true }); } catch (_) {}
  console.error(e);
  process.exit(1);
});
