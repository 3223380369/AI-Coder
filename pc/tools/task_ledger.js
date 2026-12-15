'use strict';

const ledger = require('../core/task-ledger');
const runProject = require('./run_project');
const store = require('../core/store');

function settingsOf(ctx) { return (ctx && ctx.settings) || store.getSettings(); }
function workspaceOf(ctx) { return (ctx && ctx.workspace) || store.workspace(); }

function brief(state) {
  if (!state) return '';
  const plan = (state.plan || []).map(p => `${p.id}:${p.status === 'done' ? '✓' : p.status === 'failed' ? '✗' : '○'} ${p.text}`).join('\n');
  const acc = (state.acceptance || []).map(a => `${a.id}:${a.status === 'verified' ? '✓' : a.status === 'failed' ? '✗' : '○'} ${a.text}${a.verifiedBy ? '（' + a.verifiedBy + '）' : ''}`).join('\n');
  const last = (state.checkpoints || []).slice(-5).map(c => `- ${c.at} ${c.step} [${c.status}] ${c.note || ''}`).join('\n');
  return [
    `任务 ${state.id}：${state.title}`,
    `状态：${state.status}`,
    `目标：${state.goal}`,
    plan ? '计划：\n' + plan : '',
    '验收：\n' + acc,
    state.next ? '下一步：' + state.next : '',
    last ? '最近检查点：\n' + last : '',
  ].filter(Boolean).join('\n');
}

async function run(args, ctx) {
  const settings = settingsOf(ctx);
  const workspace = workspaceOf(ctx);
  const action = String((args && args.action) || 'status').toLowerCase();
  const id = String((args && args.task_id) || '');

  if (action === 'start' || action === 'create') {
    const r = ledger.create(args || {}, settings, workspace);
    if (!r.ok) return r;
    return { ok: true, task_id: r.id, output: r.output + '\n\n' + brief(r.state) };
  }
  if (action === 'status' || action === 'resume') {
    const r = ledger.status(id || null, settings, workspace);
    if (!r.ok) return r;
    const integ = r.integrity && r.integrity.ok ? '事件链完整（' + r.integrity.events + ' 条，哈希链通过）' : '事件链异常：' + (r.integrity && r.integrity.error || '未知');
    return { ok: true, task_id: r.task_id, state: r.state, integrity: r.integrity, output: brief(r.state) + '\n完整性：' + integ };
  }
  if (action === 'list') {
    const r = ledger.list(settings, workspace, args && args.limit);
    if (!r.ok) return r;
    const lines = r.tasks.map(t => `${t.active ? '*' : ' '} ${t.id} [${t.status}] ${t.title}｜验收 ${t.acceptance.filter(a => a.status === 'verified').length}/${t.acceptance.length}｜检查点 ${t.checkpoints}｜${t.updatedAt}`).join('\n');
    return { ok: true, tasks: r.tasks, output: lines || '当前工作区还没有长任务台账' };
  }
  if (action === 'checkpoint') {
    const r = ledger.checkpoint(id || null, args || {}, settings, workspace);
    if (!r.ok) return r;
    return { ok: true, task_id: r.task_id, checkpoint: r.checkpoint, output: r.output + '\n\n' + brief(r.state) };
  }
  if (action === 'verify') {
    if (!settings.allowCodeExec) {
      return { ok: false, output: '验收需要真实执行命令，但设置里未启用“允许沙盒执行项目与代码”。请先在设置中开启并保存，再重试验收。' };
    }
    const acceptanceId = String((args && args.acceptance_id) || '');
    const acceptanceIds = Array.isArray(args && args.acceptance_ids) ? args.acceptance_ids.map(String) : [];
    if (!acceptanceId && !acceptanceIds.length) return { ok: false, output: 'verify 必须指定 acceptance_id（或 acceptance_ids），不能一次命令笼统宣告全部验收通过。' };
    const r = await runProject.run({
      task: (args && args.task) || 'test',
      cwd: args && args.cwd,
      command: args && args.command,
      timeout_sec: args && args.timeout_sec,
    }, ctx);
    if (!r.command) return { ok: false, output: '无法识别验收命令：' + (r.output || '未知原因') };
    const rec = ledger.recordVerify(id || null, {
      acceptance_id: acceptanceId,
      acceptance_ids: acceptanceIds,
      task: (args && args.task) || 'test',
    }, r, settings, workspace);
    if (!rec.ok) return { ok: false, output: (r.ok ? '' : '命令执行失败，未通过验收。\n') + (rec.error || '') + '\n' + (r.output || ''), task_id: rec.task_id, result: r };
    return { ok: true, task_id: rec.task_id, acceptance: rec.acceptance, result: rec.result, output: rec.output + '\n\n' + brief(rec.state) };
  }
  if (action === 'close') {
    const r = ledger.close(id || null, settings, workspace);
    if (!r.ok) return r;
    return { ok: true, task_id: r.task_id, output: r.output };
  }
  return { ok: false, output: '未知 action：' + action + '；支持 start/status/checkpoint/verify/close/list' };
}

module.exports = {
  name: 'task_ledger',
  description: '长任务持久台账（跨轮/跨对话恢复）：start 建账，checkpoint 记录计划与证据，verify 真实命令逐项验收，close 仅在全部验收通过后关闭。用于多步骤、构建/测试/打包、联网研究、跨文件改造和需要断点续跑的任务；不要用文字“已完成”代替验收。',
  parameters: {
    type: 'object',
    properties: {
      action: { type: 'string', enum: ['start', 'status', 'checkpoint', 'verify', 'close', 'list'], description: 'start=建账；status/resume=读取当前任务；checkpoint=记录步骤/证据；verify=真实执行命令验收；close=关闭；list=列任务' },
      task_id: { type: 'string', description: '任务 id；status/checkpoint/verify/close 省略时用当前工作区活动任务' },
      title: { type: 'string', description: 'start 用：短标题' },
      goal: { type: 'string', description: 'start 用：可检验的最终目标' },
      plan: { type: 'array', items: { type: 'string' }, description: 'start 用：计划步骤，按顺序' },
      acceptance: { type: 'array', items: { type: 'string' }, description: 'start 用：至少一条可执行验收标准，如“npm test 退出码 0”“EXE 构建产物存在且大小>0”' },
      risks: { type: 'array', items: { type: 'string' }, description: 'start 用：已知风险/环境边界' },
      next: { type: 'string', description: '下一步，写具体动作' },
      plan_id: { type: 'string', description: 'checkpoint 用：要更新状态计划项 id（P1…）' },
      step: { type: 'string', description: 'checkpoint 用：本步做了什么' },
      status: { type: 'string', enum: ['done', 'failed', 'blocked', 'pending', 'skipped'], description: 'checkpoint 用：本步状态' },
      note: { type: 'string', description: 'checkpoint 用：结论/失败原因' },
      evidence: { type: 'array', items: { type: 'string' }, description: 'checkpoint 用：证据摘要（日志关键行、文件路径、URL 标题）' },
      files: { type: 'array', items: { type: 'string' }, description: 'checkpoint 用：相对工作区的文件，工具会真实计算存在性与 sha256' },
      acceptance_id: { type: 'string', description: 'verify 用：要验收的单个 id（A1…）' },
      acceptance_ids: { type: 'array', items: { type: 'string' }, description: 'verify 用：一次命令覆盖多个验收项时显式列出' },
      task: { type: 'string', enum: ['test', 'build', 'lint', 'typecheck', 'run', 'install', 'custom'], description: 'verify 用：run_project 的真实任务类型' },
      command: { type: 'string', description: 'verify 用：task=custom 时的显式命令' },
      cwd: { type: 'string', description: 'verify 用：相对工作区的子目录' },
      timeout_sec: { type: 'integer', description: 'verify 用：超时秒数，默认取设置' },
      limit: { type: 'integer', description: 'list 用：最多返回条数' },
    },
    required: ['action'],
  },
  run,
};
