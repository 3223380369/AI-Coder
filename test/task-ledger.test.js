'use strict';

const fs = require('fs');
const os = require('os');
const path = require('path');
const assert = require('assert');
const ledger = require('../core/task-ledger');
const tool = require('../tools/task_ledger');

function tmpdir() { return fs.mkdtempSync(path.join(os.tmpdir(), 'aicoder-ledger-')); }

(async () => {
  const root = tmpdir();
  const workspace = path.join(root, 'ws');
  fs.mkdirSync(workspace, { recursive: true });
  fs.writeFileSync(path.join(workspace, 'package.json'), JSON.stringify({ name: 'ledger-fixture', version: '1.0.0', scripts: { test: 'node -e "console.log(\'ledger-ok\')"' } }, null, 2));
  fs.writeFileSync(path.join(workspace, 'artifact.txt'), 'real artifact');
  const settings = {
    taskLedgerDir: path.join(root, 'tasks'),
    allowCodeExec: true,
    testTimeoutSec: 30,
    toolOutputCap: 8000,
dummy: 0,
  };
  const ctx = { settings, workspace };

  const badStart = await tool.run({ action: 'start', goal: '错误参数测试', plan: ['x'] }, ctx);
  assert.strictEqual(badStart.ok, false, '没有验收项不能建账');
  assert.ok(badStart.output && /acceptance/.test(badStart.output), '失败必须给模型可读的 output，不能是空字符串');

  const stringStart = await tool.run({
    action: 'start',
    goal: '验收项写成文字也要能建账',
    plan: ['建账'],
    acceptance: 'A1 npm test 退出码 0；A2 npm test 再跑一次退出码 0',
  }, ctx);
  assert.strictEqual(stringStart.ok, true, stringStart.output);
  assert.strictEqual(stringStart.state.acceptance.length, 2, '一段 acceptance 文字必须拆成两条验收项，而不是整段吞掉');
  assert.ok(/已拆成 2 条验收项/.test(stringStart.output), '文字降级必须明确告警');

  const aliasStart = await tool.run({ action: 'start', goal: '兼容 acceptance_ids', plan: ['x'], acceptance_ids: ['A1'] }, ctx);
  assert.strictEqual(aliasStart.ok, true, 'acceptance_ids 应降级为可验收槽位，避免小模型死循环');
  assert.ok(/只收到 acceptance_ids/.test(aliasStart.output), '降级必须明确告警');
  assert.ok(/npm run test|npm test/.test(aliasStart.acceptance[0].text), '降级验收项必须绑定项目真实命令');

  const start = await tool.run({
    action: 'start',
    title: '台账回归任务',
    goal: '证明台账能持久化、真实验收、拒绝假关闭',
    plan: ['建立台账', '跑通真实测试', '校验事件链'],
    acceptance: ['npm test 退出码 0', '重复执行 npm test 仍退出码 0'],
    risks: ['3B 模型可能想跳过验收'],
  }, ctx);
  assert.strictEqual(start.ok, true, start.output);
  const id = start.task_id;
  assert.ok(/^t[0-9a-z]+/i.test(id));
  assert.ok(start.state && start.state.acceptance.length === 2, 'start 必须返回状态，供前端/守卫判断闭环');

  const cp = await tool.run({ action: 'checkpoint', task_id: id, plan_id: 'P1', step: '建立台账', status: 'done', note: '台账文件已落盘', files: ['package.json', 'artifact.txt'], evidence: ['package.json 存在'], next: '跑测试' }, ctx);
  assert.strictEqual(cp.ok, true, cp.output);
  assert.ok(cp.checkpoint.files.every(f => f.exists && f.sha256), '文件证据必须带真实 sha256');

  const earlyClose = await tool.run({ action: 'close', task_id: id }, ctx);
  assert.strictEqual(earlyClose.ok, false, '验收未通过前不得关闭');
  assert.ok(/验收项没有真实验收/.test(earlyClose.error), earlyClose.error);
  assert.ok(earlyClose.output && earlyClose.output.length > 0, '关闭失败也必须给模型可读输出');

  const v1 = await tool.run({ action: 'verify', task_id: id, acceptance_id: 'A1', task: 'test' }, ctx);
  assert.strictEqual(v1.ok, true, v1.output);
  assert.strictEqual(v1.acceptance[0].status, 'verified');

  const v2 = await tool.run({ action: 'verify', task_id: id, acceptance_id: 'A2', task: 'test' }, ctx);
  assert.strictEqual(v2.ok, true, v2.output);

  const block = ledger.promptBlock(settings, workspace);
  assert.ok(block.includes('台账回归任务') && block.includes('A1:✓'), '活动任务必须注入目标与验收进度');

  const done = await tool.run({ action: 'close', task_id: id }, ctx);
  assert.strictEqual(done.ok, true, done.output);
  const doneState = ledger.status(id, settings, workspace).state;
  assert.strictEqual(doneState.status, 'done');
  assert.ok(doneState.plan.every(p => p.status === 'done'), '关闭后未失败的计划项必须同步收口，不能停留在待办');
  assert.strictEqual(doneState.next, '', '关闭后不应再保留下一步，避免恢复时误以为任务未完成');

  // 状态快照丢失后重放关闭事件，计划收口必须一致。
  fs.unlinkSync(path.join(settings.taskLedgerDir, id, 'state.json'));
  const replayed = ledger.status(id, settings, workspace);
  assert.strictEqual(replayed.ok, true, replayed.error);
  assert.strictEqual(replayed.state.recovered, true);
  assert.ok(replayed.state.plan.every(p => p.status === 'done'), '重放关闭事件后计划项仍应全部完成');

  // 没有命令、只靠工作区真实文件变化通过的验收，来源必须标成 workspace，不能冒充 command。
  const wsTask = ledger.create({ title: '文件变化验收来源', goal: '区分文件级验收与命令验收', plan: ['检查文件'], acceptance: ['工作区至少一个真实文件发生变化'] }, settings, workspace);
  const wsRec = ledger.recordVerify(wsTask.id, { acceptance_id: 'A1', task: 'audit' }, { ok: true, command: '', code: 0, ms: 0, output: '真实改动文件：added artifact.txt' }, settings, workspace);
  assert.strictEqual(wsRec.ok, true, wsRec.output || wsRec.error);
  assert.strictEqual(wsRec.state.acceptance[0].verifiedBy, 'workspace', '文件级验收不能标成命令验收');
  assert.ok(/工作区文件变化已核实/.test(wsRec.state.checkpoints[0].note), '检查点说明必须与实际验收方式一致');
  const wsClose = ledger.close(wsTask.id, settings, workspace);
  assert.strictEqual(wsClose.ok, true, wsClose.output || wsClose.error);
  assert.ok(wsClose.state.plan.every(p => p.status === 'done'), '文件级任务关闭后计划也必须收口');

  // 验收时实际执行的命令必须回填到验收项，不能留下“by=command 但 command 为空”。
  const cmdTask = ledger.create({ title: '命令回填', goal: '验收项回填真实命令', plan: ['跑语法检查'], acceptance: ['语法检查退出码 0'] }, settings, workspace);
  const cmdRec = ledger.recordVerify(cmdTask.id, { acceptance_id: 'A1', task: 'audit' }, { ok: true, command: 'node --check "artifact.js"', code: 0, ms: 12, output: 'ok' }, settings, workspace);
  assert.strictEqual(cmdRec.ok, true, cmdRec.output || cmdRec.error);
  assert.strictEqual(cmdRec.state.acceptance[0].command, 'node --check "artifact.js"', '验收命令必须回填到验收项');
  ledger.close(cmdTask.id, settings, workspace);

  const doneBlock = ledger.promptBlock(settings, workspace);
  assert.strictEqual(doneBlock, '', '已完成任务不应继续注入上下文');

  const list = await tool.run({ action: 'list' }, ctx);
  assert.strictEqual(list.ok, true);
  assert.ok(list.tasks.some(t => t.id === id && t.status === 'done'));

  const bind = ledger.create({ title: '命令绑定测试', goal: '不能用测试命令冒充构建验收', plan: ['x'], acceptance: ['npm run build 退出码 0'] }, settings, workspace);
  const bindVerify = await tool.run({ action: 'verify', task_id: bind.id, acceptance_id: 'A1', task: 'test' }, ctx);
  assert.strictEqual(bindVerify.ok, false, 'A1 绑定 build，不能用 test 命令冒充');
  assert.ok(/绑定命令/.test(bindVerify.output), bindVerify.output);
  assert.strictEqual(ledger.inferCommand('A2 npm run build 退出码 0 且 dist/result.txt 含 add=5'), 'npm run build');
  assert.strictEqual(ledger.inferCommand('A3 node -e "console.log(1)" 退出码 0'), 'node -e "console.log(1)"');

  const nodeTask = ledger.create({ title: 'custom 命令回填测试', goal: '模型漏传 command 时从验收文字回填', plan: ['x'], acceptance: ['A1 node -e "console.log(1)" 退出码 0'] }, settings, workspace);
  const autoCommand = await tool.run({ action: 'verify', task_id: nodeTask.id, acceptance_id: 'A1', task: 'custom' }, ctx);
  assert.strictEqual(autoCommand.ok, true, autoCommand.output);

  // 篡改事件链：状态完整性必须失败，且新的 checkpoint 必须被拒绝。
  const events = path.join(settings.taskLedgerDir, id, 'events.jsonl');
  const lines = fs.readFileSync(events, 'utf8').trim().split(/\r?\n/);
  const bad = JSON.parse(lines[1]);
  bad.data.checkpoint.note = '被篡改的结论';
  lines[1] = JSON.stringify(bad);
  fs.writeFileSync(events, lines.join('\n') + '\n');
  const st = ledger.status(id, settings, workspace);
  assert.strictEqual(st.ok, false, '篡改后 status 必须报告事件链损坏');
  assert.ok(/哈希校验失败|哈希断裂/.test(st.error), st.error);
  const cp2 = await tool.run({ action: 'checkpoint', task_id: id, step: '篡改后写入' }, ctx);
  assert.strictEqual(cp2.ok, false);
  assert.ok(/哈希|事件链|完整性/.test(cp2.error), cp2.error);

  // 状态快照丢失、事件链仍完整：必须能从事件重放恢复，而不是报“任务丢失”。
  const t2 = ledger.create({ title: '恢复测试', goal: '从事件重放', plan: ['写一步'], acceptance: ['npm test 退出码 0'] }, settings, workspace);
  await tool.run({ action: 'checkpoint', task_id: t2.id, plan_id: 'P1', step: '写一步', status: 'done' }, ctx);
  fs.unlinkSync(path.join(settings.taskLedgerDir, t2.id, 'state.json'));
  const rec = ledger.status(t2.id, settings, workspace);
  assert.strictEqual(rec.ok, true, rec.error);
  assert.strictEqual(rec.state.recovered, true);
  assert.strictEqual(rec.state.plan[0].status, 'done');
  assert.ok(rec.integrity.events >= 2);

  const blocked = await tool.run({ action: 'checkpoint', task_id: t2.id, plan_id: 'P1', step: '等待外部环境', status: 'blocked', note: '缺少依赖' }, ctx);
  assert.strictEqual(blocked.ok, true, blocked.output);
  assert.strictEqual(ledger.status(t2.id, settings, workspace).state.plan[0].status, 'pending', 'blocked 不能把计划项误标为完成');
  assert.strictEqual(ledger.status(t2.id, settings, workspace).state.status, 'blocked');

  const nodeTask2 = await tool.run({
    action: 'start',
    goal: '任务名写错时用验收项绑定命令兜底',
    plan: ['建账'],
    acceptance: ['node -e "console.log(\'fallback-ok\')" 退出码 0'],
  }, ctx);
  const vWrongTask2 = await tool.run({ action: 'verify', task_id: nodeTask2.task_id, acceptance_id: 'A1', task: 'run' }, ctx);
  assert.strictEqual(vWrongTask2.ok, true, 'task 写成未识别的 run 时，应回退到验收项绑定的 node 命令：' + vWrongTask2.output);
  assert.strictEqual(vWrongTask2.acceptance[0].status, 'verified');
  const close2 = await tool.run({ action: 'close', task_id: nodeTask2.task_id }, ctx);
  assert.strictEqual(close2.ok, true, close2.output);

  console.log('task-ledger PASS');
})().catch(e => { console.error(e); process.exit(1); });
