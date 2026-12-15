'use strict';
const assert = require('assert');
const { formatLedgerGuard } = require('../core/agent');

const open = formatLedgerGuard({
  attempted: true, started: false, closedVerified: false, taskId: '',
  lastState: null,
  failures: [{ action: 'start', output: 'start 的验收项必须用 acceptance 数组' }],
});
assert.ok(/不能宣称完成/.test(open), open);
assert.ok(/start 未成功/.test(open), open);
assert.ok(/start →/.test(open), open);

const running = formatLedgerGuard({
  attempted: true, started: true, closedVerified: false, taskId: 't123',
  lastState: { status: 'running', acceptance: [
    { id: 'A1', text: 'npm test', status: 'verified' },
    { id: 'A2', text: 'npm run build', status: 'pending' },
  ] },
  failures: [],
});
assert.ok(/t123/.test(running), running);
assert.ok(/1\/2 verified/.test(running), running);
assert.ok(/A2=npm run build（pending）/.test(running), running);

const closed = formatLedgerGuard({ attempted: true, started: true, closedVerified: true, taskId: 't123' });
assert.strictEqual(closed, '', '闭环任务不应覆盖模型正文');

const untouched = formatLedgerGuard({ attempted: false });
assert.strictEqual(untouched, '', '没有使用台账的普通问答不能被误伤');

console.log('agent-ledger-guard PASS');
