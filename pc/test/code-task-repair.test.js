'use strict';

const assert = require('assert');
const fs = require('fs');
const os = require('os');
const path = require('path');

const project = require('../tools/run_project');
const codeTask = require('../tools/code_task');
const originalRun = project.run;

function json(obj) {
  return JSON.stringify(obj);
}

async function runCase() {
  const ws = fs.mkdtempSync(path.join(os.tmpdir(), 'aicoder-code-task-'));
  fs.writeFileSync(path.join(ws, 'a.js'), 'module.exports = 0;\n', 'utf8');

  let verifyCalls = 0;
  project.run = async () => {
    verifyCalls++;
    if (verifyCalls === 1) {
      return { ok: false, code: 1, command: 'npm test', output: 'AssertionError: expected 2 but got 0' };
    }
    return { ok: true, code: 0, command: 'npm test', output: '1 passing' };
  };

  const ctx = {
    base: {},
    workspace: ws,
    signal: null,
    settings: { allowCodeExec: true, codeTaskRepairAttempts: 1, toolOutputCap: 12000 },
    complete: async (base, messages) => {
      const sys = String((messages && messages[0] && messages[0].content) || '');
      if (sys.includes('代码任务规划')) {
        return json({ goal: '让测试通过', steps: ['检查实现'], acceptance: ['npm test 通过'], risks: [] });
      }
      if (sys.includes('代码实现')) {
        return json({ summary: '初始实现', files: [{ path: 'a.js', content: 'module.exports = 0;\n' }], notes: '' });
      }
      if (sys.includes('代码修复')) {
        return json({ summary: '按失败输出改成 2', files: [{ path: 'a.js', content: 'module.exports = 2;\n' }], notes: '' });
      }
      throw new Error('未预期的子智能体调用');
    },
  };

  try {
    const result = await codeTask.run({ task: '修复 a.js', apply: true, review: false, verify_task: 'test' }, ctx);
    assert.strictEqual(result.ok, true, '修复并复验通过后应返回 ok=true');
    assert.strictEqual(fs.readFileSync(path.join(ws, 'a.js'), 'utf8'), 'module.exports = 2;\n');
    assert.strictEqual(verifyCalls, 2, '应先初次验收，再在修复后复验');
    assert.ok(result.output.includes('自动修复'), '输出应说明自动修复轮次');
    assert.ok(result.output.includes('1 passing'), '输出应包含真实复验结果');
  } finally {
    fs.rmSync(ws, { recursive: true, force: true });
  }
}

async function runFailureCase() {
  const ws = fs.mkdtempSync(path.join(os.tmpdir(), 'aicoder-code-task-fail-'));
  fs.writeFileSync(path.join(ws, 'b.js'), 'module.exports = 0;\n', 'utf8');
  project.run = async () => ({ ok: false, code: 1, command: 'npm test', output: 'still failing' });
  const ctx = {
    base: {},
    workspace: ws,
    signal: null,
    settings: { allowCodeExec: true, codeTaskRepairAttempts: 1, toolOutputCap: 12000 },
    complete: async (base, messages) => {
      const sys = String((messages && messages[0] && messages[0].content) || '');
      if (sys.includes('代码任务规划')) return json({ goal: '让测试通过', steps: [], acceptance: [], risks: [] });
      if (sys.includes('代码实现')) return json({ summary: '初始实现', files: [{ path: 'b.js', content: 'module.exports = 0;\n' }] });
      if (sys.includes('代码修复')) return json({ summary: '再试一次', files: [{ path: 'b.js', content: 'module.exports = 1;\n' }] });
      throw new Error('未预期的子智能体调用');
    },
  };
  try {
    const result = await codeTask.run({ task: '修复 b.js', apply: true, review: false, verify_task: 'test' }, ctx);
    assert.strictEqual(result.ok, false, '修复后仍失败时不能伪装成成功');
    assert.ok(result.output.includes('未通过'), '应明确报告最终验收未通过');
  } finally {
    fs.rmSync(ws, { recursive: true, force: true });
  }
}

async function runReviewBlockedCase() {
  const ws = fs.mkdtempSync(path.join(os.tmpdir(), 'aicoder-code-task-review-'));
  fs.writeFileSync(path.join(ws, 'c.js'), 'module.exports = 0;\n', 'utf8');
  project.run = async () => ({ ok: true, code: 0, command: 'npm test', output: 'unexpected' });
  const ctx = {
    base: {},
    workspace: ws,
    signal: null,
    settings: { allowCodeExec: true, codeTaskRepairAttempts: 1, toolOutputCap: 12000 },
    complete: async (base, messages) => {
      const sys = String((messages && messages[0] && messages[0].content) || '');
      if (sys.includes('代码任务规划')) return json({ goal: '写入候选实现', steps: [], acceptance: [], risks: [] });
      if (sys.includes('代码实现')) return json({ summary: '候选实现', files: [{ path: 'c.js', content: 'module.exports = 2;\n' }] });
      if (sys.includes('独立代码审查')) return json({ verdict: 'needs_fix', issues: ['导出不完整'], missing: [], suggestions: [] });
      throw new Error('未预期的子智能体调用');
    },
  };
  try {
    const result = await codeTask.run({ task: '改 c.js', apply: true, review: true, force: false, verify: true, verify_task: 'test' }, ctx);
    assert.strictEqual(result.ok, false, 'reviewer 拦截写入时必须返回 ok=false');
    assert.strictEqual(fs.readFileSync(path.join(ws, 'c.js'), 'utf8'), 'module.exports = 0;\n', '被拦截时不能写盘');
    assert.ok(result.output.includes('未落地'), '输出必须明确说明未落地');
  } finally {
    fs.rmSync(ws, { recursive: true, force: true });
  }
}

(async () => {
  try {
    await runCase();
    await runFailureCase();
    await runReviewBlockedCase();
    console.log('code task repair checks passed');
  } finally {
    project.run = originalRun;
  }
})().catch(err => {
  console.error(err && err.stack || err);
  process.exit(1);
});
