'use strict';

const fs = require('fs');
const os = require('os');
const path = require('path');
const assert = require('assert');
const auditor = require('../core/auditor');

function tmpdir() { return fs.mkdtempSync(path.join(os.tmpdir(), 'aicoder-auditor-')); }

(async () => {
  const root = tmpdir();
  const workspace = path.join(root, 'ws');
  fs.mkdirSync(workspace, { recursive: true });
  fs.writeFileSync(path.join(workspace, 'package.json'), JSON.stringify({
    name: 'auditor-fixture', version: '1.0.0',
    scripts: { test: 'node -e "console.log(\'auditor-ok\')"' },
  }, null, 2));

  const settings = { allowCodeExec: true, testTimeoutSec: 30, toolOutputCap: 8000 };
  const before = auditor.snapshot(workspace);
  fs.writeFileSync(path.join(workspace, 'feature.js'), 'module.exports = function feature() { return 42; };\n');
  const after = auditor.snapshot(workspace);

  const changed = auditor.diff(before, after);
  assert.strictEqual(changed.length, 1, '快照必须识别新增文件');
  assert.strictEqual(changed[0].path, 'feature.js');
  assert.strictEqual(changed[0].change, 'added');

  const good = await auditor.audit({ workspace, settings, before, after, task: 'test' });
  assert.strictEqual(good.ok, true, good.facts.join('\n'));
  assert.ok(good.changed.some(x => x.path === 'feature.js' && x.sha256), '改动文件必须带真实哈希');
  assert.ok(/退出码\s*0/.test(good.facts.join('\n')), good.facts.join('\n'));

  const noChange = await auditor.audit({ workspace, settings, before: after, after, task: 'test' });
  assert.strictEqual(noChange.ok, false, '没有真实文件变化不能通过完成门');
  assert.ok(/真实改动文件：无/.test(noChange.facts.join('\n')), noChange.facts.join('\n'));

  const noCommandRoot = path.join(root, 'plain');
  fs.mkdirSync(noCommandRoot, { recursive: true });
  fs.writeFileSync(path.join(noCommandRoot, 'plain.js'), 'module.exports = 1;\n');
  const plainBefore = auditor.snapshot(noCommandRoot);
  fs.writeFileSync(path.join(noCommandRoot, 'plain.js'), 'module.exports = 22;\n');
  const plainAfter = auditor.snapshot(noCommandRoot);
  const plain = await auditor.audit({ workspace: noCommandRoot, settings, before: plainBefore, after: plainAfter });
  assert.strictEqual(plain.ok, true, '没有项目清单时应回退到 node --check 真实语法验收：' + plain.facts.join('\n'));
  assert.ok(/node --check/.test(plain.verification.command), plain.verification.command);

  console.log('auditor PASS');
})().catch(e => { console.error(e); process.exit(1); });
