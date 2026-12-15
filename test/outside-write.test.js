'use strict';

const assert = require('assert');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { execTool } = require('../core/agent');
const { DEFAULTS } = require('../core/settings-schema');

(async () => {
  const tag = process.pid;
  const ws = path.join(os.tmpdir(), 'aicoder-ws-' + tag);
  const outside = path.join(os.tmpdir(), 'aicoder-outside-' + tag + '.txt');
  fs.mkdirSync(ws, { recursive: true });
  try { fs.rmSync(outside, { force: true }); } catch (_) {}

  const settings = Object.assign({}, DEFAULTS, { allowCodeExec: true, writeCapMb: 8 });
  const baseCtx = { workspace: ws, settings, userText: '把内容写到工作区外', allowedTools: null };

  let asked = '';
  const r1 = await execTool({ tool: 'write_file', path: outside, content: 'approval-ok' }, Object.assign({}, baseCtx, {
    confirmOutsideWrite: async (p) => { asked = p; return 'once'; },
    outsideWriteApproved: new Set(),
  }));
  assert.strictEqual(r1.ok, true, r1.output);
  assert.strictEqual(path.resolve(asked), path.resolve(outside));
  assert.strictEqual(fs.readFileSync(outside, 'utf8'), 'approval-ok');

  const r2 = await execTool({ tool: 'write_file', path: outside + '.deny', content: 'should-not-write' }, Object.assign({}, baseCtx, {
    confirmOutsideWrite: async () => 'no',
    outsideWriteApproved: new Set(),
  }));
  assert.strictEqual(r2.ok, false);
  assert.ok(!fs.existsSync(outside + '.deny'));

  const approved = new Set([path.resolve(outside + '.session')]);
  const r3 = await execTool({ tool: 'write_file', path: outside + '.session', content: 'session-ok' }, Object.assign({}, baseCtx, {
    confirmOutsideWrite: async () => { throw new Error('不应再次询问'); },
    outsideWriteApproved: approved,
  }));
  assert.strictEqual(r3.ok, true, r3.output);
  assert.strictEqual(fs.readFileSync(outside + '.session', 'utf8'), 'session-ok');

  const r4 = await execTool({ tool: 'write_file', path: 'inside.txt', content: 'inside-ok' }, baseCtx);
  assert.strictEqual(r4.ok, true, r4.output);
  assert.strictEqual(fs.readFileSync(path.join(ws, 'inside.txt'), 'utf8'), 'inside-ok');

  for (const p of [outside, outside + '.deny', outside + '.session']) { try { fs.rmSync(p, { force: true }); } catch (_) {} }
  fs.rmSync(ws, { recursive: true, force: true });
  console.log('outside write approval checks passed: once + deny + session + inside');
})().catch(e => { console.error(e); process.exit(1); });
