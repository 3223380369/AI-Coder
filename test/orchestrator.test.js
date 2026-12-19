'use strict';

const fs = require('fs');
const os = require('os');
const path = require('path');
const assert = require('assert');
const orchestrator = require('../core/orchestrator');

function tmpdir() { return fs.mkdtempSync(path.join(os.tmpdir(), 'aicoder-orchestrator-')); }

function fakeComplete(base, messages, settings) {
  const sys = String((messages && messages[0] && messages[0].content) || '');
  if (/长任务管理器/.test(sys)) {
    return JSON.stringify({
      goal: '把研究结论落地为可运行功能',
      steps: ['读取项目入口', '新增功能文件', '运行测试', '审计结果'],
      risks: ['小模型可能只写说明不写文件'],
    });
  }
  if (/代码任务规划子智能体/.test(sys)) {
    return JSON.stringify({
      goal: '新增一个可运行的功能模块',
      steps: ['定位入口', '写功能文件', '跑测试'],
      acceptance: ['src/feature.js 存在', 'npm test 退出码 0'],
      risks: [],
    });
  }
  if (/代码实现子智能体/.test(sys)) {
    return JSON.stringify({
      summary: '新增 feature.js，导出可调用函数',
      files: [{ path: 'src/feature.js', content: 'module.exports = function feature() { return 42; };\n' }],
      notes: '已按最小改动落地',
    });
  }
  if (/独立代码审查子智能体/.test(sys)) {
    return JSON.stringify({ verdict: 'pass', issues: [], missing: [], suggestions: [] });
  }
  return '{}';
}

(async () => {
  const root = tmpdir();
  const workspace = path.join(root, 'ws');
  fs.mkdirSync(workspace, { recursive: true });
  fs.writeFileSync(path.join(workspace, 'package.json'), JSON.stringify({
    name: 'orchestrator-fixture', version: '1.0.0',
    scripts: { test: 'node -e "console.log(\'orchestrator-ok\')"' },
  }, null, 2));

  const settings = {
    taskLedgerDir: path.join(root, 'tasks'),
    allowCodeExec: true,
    testTimeoutSec: 30,
    toolOutputCap: 8000,
    coderModel: '',
    coderEngine: 'auto',
    maxTokens: 900,
    p0MaxRounds: 1,
  };
  const events = [];
  assert.strictEqual(orchestrator.shouldAutoRun({ userText: '把 sum 函数补到项目里，让测试通过', settings, workspace }), true, '有真实验收命令的长任务必须自动进入编排器');
  assert.strictEqual(orchestrator.shouldAutoRun({ userText: '这个项目为什么这么设计？', settings, workspace }), false, '普通问答不能被编排器接管');
  const r = await orchestrator.run({
    userText: '联网研究最新 harness 项目，把值得借鉴的能力直接补到我们项目里',
    researchText: '研究结论：应在执行后增加独立审计和完成门。',
    sources: [{ title: '示例来源', url: 'https://example.com' }],
    base: 'http://127.0.0.1:1',
    settings,
    workspace,
    complete: fakeComplete,
    onTool: t => events.push(t),
  });

  assert.strictEqual(r.ok, true, r.answer);
  assert.ok(fs.existsSync(path.join(workspace, 'src', 'feature.js')), '必须产生真实文件改动');
  assert.ok(r.audit.changed.some(x => x.path === 'src/feature.js'), '审计必须看到 feature.js');
  assert.strictEqual(r.audit.verification.ok, true, r.audit.facts.join('\n'));
  assert.ok(r.ledger, '必须自动建立台账');
  assert.strictEqual(r.ledger.status, 'done', '验收通过后台账必须关闭');
  assert.ok(r.trajectory.items.every(x => x.status === 'done'), JSON.stringify(r.trajectory.items));
  assert.ok(events.some(x => x && x.name === '任务管理器'), '必须发出 Manager 轨迹');
  assert.ok(events.some(x => x && x.name === '独立审计'), '必须发出 Auditor 轨迹');
  assert.ok(events.some(x => x && x.trajectory), '必须发出可渲染的任务轨迹事件');

  // 没有真实文件变化时，完成门必须拦截，不能返回成功。
  const emptyWs = path.join(root, 'empty');
  fs.mkdirSync(emptyWs, { recursive: true });
  const fail = await orchestrator.run({
    userText: '把研究结论补到项目里',
    researchText: '只写方案不写文件。',
    sources: [{ title: '来源', url: 'https://example.com' }],
    base: 'http://127.0.0.1:1',
    settings: Object.assign({}, settings, { p0MaxRounds: 1 }),
    workspace: emptyWs,
    complete: async () => JSON.stringify({ goal: 'x', steps: ['x'], risks: [] }),
  });
  assert.strictEqual(fail.ok, false, '没有真实文件变化不能判完成');
  assert.ok(!/^已完成长任务闭环/.test(fail.answer), '未通过时不能声称已完成闭环');

  console.log('orchestrator PASS');
})().catch(e => { console.error(e); process.exit(1); });
