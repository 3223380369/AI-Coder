'use strict';

// P0 长任务闭环：自动计划 -> 自动台账 -> Manager/Executor/Auditor -> 完成门。
// 这里不依赖模型主动想起来建账；只要意图是“研究后落地/项目改造”，主流程就把任务交给编排器。
const fs = require('fs');
const path = require('path');
const store = require('./store');
const ledger = require('./task-ledger');
const auditor = require('./auditor');
const hooks = require('./hooks');
const repomap = require('./repomap');
const codeTask = require('../tools/code_task');

function clip(s, n) {
  const t = String(s == null ? '' : s);
  return n > 0 ? t.slice(0, n) : t;
}

function oneLine(s, n) {
  return clip(String(s == null ? '' : s).replace(/\s+/g, ' ').trim(), n || 240);
}

function parseJson(text) {
  const src = String(text || '').replace(/```(?:json)?/gi, '```');
  const starts = ['{', '['];
  for (const st of starts) {
    const i = src.indexOf(st);
    if (i < 0) continue;
    const end = st === '{' ? src.lastIndexOf('}') : src.lastIndexOf(']');
    if (end <= i) continue;
    try { return JSON.parse(src.slice(i, end + 1)); } catch (_) {}
  }
  return null;
}

function isImplementationRequest(text) {
  const s = String(text || '');
  if (!s.trim()) return false;
  const action = /(补到|补充到|落地|实现|接入|集成|改到|写进|加进|加到|应用到|迁移到|重构|修复|优化|完善|升级|做成|接上|搬进)/;
  const target = /(项目|代码|仓库|工作区|系统|模块|功能|能力|工程|产品|应用|app|工具)/i;
  if (action.test(s) && target.test(s)) return true;
  if (/(把|将).{0,40}(研究|调研|资料|结论|能力|方案).{0,30}(补|加|落|接|写|改|做)/.test(s)) return true;
  return false;
}

function isLongTask(text) {
  const s = String(text || '').trim();
  if (isImplementationRequest(s)) return true;
  if (s.length < 48) return false;
  if (/^(你好|您好|嗨|谢谢|在吗|早上好|晚上好)/.test(s) && s.length < 90) return false;
  return /(项目|代码|文件|修复|重构|实现|落地|接入|编译|打包|测试|验收|部署|跨文件|长任务)/.test(s) && s.length >= 80;
}

function shouldBridge(input) {
  const s = input || {};
  return !!(s.researchDone && Array.isArray(s.sources) && s.sources.length && isImplementationRequest(s.text));
}

function walkCodeFiles(root, max) {
  const out = [];
  const limit = Math.max(1, Number(max) || 3000);
  const stack = [path.resolve(root)];
  const skip = new Set(['.git', 'node_modules', 'dist', 'build', 'out', 'target', 'vendor', '.venv', 'venv', '__pycache__', '.next', '.nuxt', 'coverage', '.gradle', '.idea']);
  while (stack.length && out.length < limit) {
    const dir = stack.pop();
    let ents = [];
    try { ents = fs.readdirSync(dir, { withFileTypes: true }); } catch (_) { continue; }
    for (const e of ents) {
      if (out.length >= limit) break;
      const full = path.join(dir, e.name);
      if (e.isDirectory()) {
        if (!skip.has(e.name) && !e.name.startsWith('.')) stack.push(full);
        continue;
      }
      if (!e.isFile()) continue;
      const ext = path.extname(e.name).toLowerCase();
      if (!repomap.CODE_EXT.has(ext)) continue;
      if (!repomap.shouldIndex(full)) continue;
      try {
        if (fs.statSync(full).size > 160000) continue;
      } catch (_) { continue; }
      out.push(full);
    }
  }
  return out;
}

function selectFiles(workspace, query, limit) {
  const root = path.resolve(workspace || '.');
  const files = walkCodeFiles(root, 3000);
  if (!files.length) return [];
  let built;
  try { built = repomap.build(root, { files, query: String(query || '') }); } catch (_) { return []; }
  const n = Number(limit);
  const rows = built.rows || [];
  const max = Number.isFinite(n) && n > 0 ? Math.floor(n) : rows.length;
  return rows.slice(0, max).map(r => r.rel).filter(Boolean);
}

function emit(onTool, id, name, args, result) {
  if (typeof onTool !== 'function') return;
  try {
    onTool({ id, name, args: args || {}, result: result || null });
  } catch (_) {}
}

function trajectoryEvent(onTool, trajectory) {
  if (typeof onTool !== 'function') return;
  try {
    const ok = trajectory.items.every(x => x.status !== 'failed') && trajectory.status !== 'failed';
    onTool({
      id: 'p0-trajectory',
      name: '任务轨迹',
      trajectory,
      result: { ok, output: trajectory.items.map(x => x.phase + '：' + (x.detail || x.status)).join('\n') },
    });
  } catch (_) {}
}

function initialTrajectory(plan) {
  return {
    id: 'p0-trajectory',
    status: 'running',
    title: plan.title || '长任务轨迹',
    items: [
      { phase: '计划', status: 'done', detail: (plan.steps || []).map((s, i) => (i + 1) + '. ' + s).join('；') },
      { phase: '执行', status: 'pending', detail: '' },
      { phase: '审计', status: 'pending', detail: '' },
      { phase: '验收', status: 'pending', detail: '' },
    ],
  };
}

function setTrajectory(traj, phase, status, detail) {
  const item = (traj.items || []).find(x => x.phase === phase);
  if (item) { item.status = status; item.detail = oneLine(detail, 500); }
  if (traj.items.some(x => x.status === 'failed')) traj.status = 'failed';
  else if (traj.items.every(x => x.status === 'done')) traj.status = 'done';
}

function acceptanceFor(text, workspace) {
  const det = auditor.detectAcceptance(workspace, text);
  const fileItem = { id: 'A1', text: '工作区至少一个真实文件发生变化', command: '' };
  const verifyItem = det.command
    ? { id: 'A2', text: det.command + ' 退出码 0', command: det.command }
    : { id: 'A2', text: '真实语法/项目验收命令退出码 0', command: '' };
  return { acceptance: [fileItem, verifyItem], detect: det };
}

function deterministicPlan(text, workspace) {
  const acc = acceptanceFor(text, workspace);
  return {
    title: oneLine(text, 80) || '长任务',
    goal: String(text || '').trim(),
    steps: [
      '读取工作区结构和相关文件，确定最小改动面',
      '按研究结论或用户目标实施真实文件修改',
      '运行项目验收命令并记录退出码',
      '独立审计文件变化与验收结果，全部通过后关闭台账',
    ],
    acceptance: acc.acceptance,
    detect: acc.detect,
    source: 'fallback',
  };
}

function cleanStep(s) {
  return oneLine(s, 300).replace(/^\s*(?:\d+[.、)]|[-*•])\s*/, '');
}

async function managerPlan(opts) {
  const base = opts.base;
  const complete = opts.complete;
  const settings = opts.settings || {};
  const text = String(opts.userText || '');
  const research = clip(opts.researchText || '', 5000);
  const invLimit = Number(settings.p0FileLimit);
  const inventory = selectFiles(opts.workspace, text, invLimit > 0 ? invLimit : 40);
  if (!base || typeof complete !== 'function') return deterministicPlan(text, opts.workspace);
  const subCap = Number(settings.p0SubMaxTokens);
  const subMax = Number.isFinite(subCap) && subCap > 0 ? Math.floor(subCap) : (Number(settings.maxTokens) || 0);
  const sub = Object.assign({}, settings, { deepThinking: false, thinkingMode: 'off', maxTokens: subMax });
  const prompt = [
    '你是长任务管理器。只输出 JSON 对象，不要 Markdown，不要代码块。',
    '字段：goal（一句话目标）、steps（3-6 条可执行步骤）、risks（0-3 条风险）。',
    '本轮只做一个最小可验收改动：步骤必须围绕一个核心文件或模块，优先复用项目已有结构。',
    '不要把“部署/复刻整个上游项目、搭建完整框架、一次实现多个模块”写进本轮计划；研究结论只取一个最值得落地的最小能力。',
    '不要写验收命令，验收由系统按真实项目自动探测；不要声称已经完成。',
    '',
    '用户任务：' + text,
    inventory.length ? '\n工作区现有文件（只能按这些文件的真实语言和结构规划，不要凭空假设 TypeScript/框架）：\n' + inventory.map(x => '- ' + x).join('\n') : '',
    research ? '\n研究结论（只能作为实施依据，不能直接当完成）：\n' + research : '',
  ].join('\n');
  try {
    const raw = await complete(base, [
      { role: 'system', content: '你是严谨的长任务管理器，只做计划和风险识别。' },
      { role: 'user', content: prompt },
    ], sub, opts.signal);
    const j = parseJson(raw);
    const steps = Array.isArray(j && j.steps) ? j.steps.map(x => cleanStep(x)).filter(Boolean).slice(0, 6) : [];
    if (!j || !String(j.goal || '').trim() || !steps.length) return deterministicPlan(text, opts.workspace);
    const det = acceptanceFor(text, opts.workspace);
    return {
      title: oneLine(text, 80) || '长任务',
      goal: oneLine(j.goal, 500),
      steps,
      acceptance: det.acceptance,
      detect: det.detect,
      risks: Array.isArray(j.risks) ? j.risks.map(x => oneLine(x, 240)).filter(Boolean).slice(0, 3) : [],
      source: 'manager',
      managerRaw: clip(raw, 1200),
    };
  } catch (_) {
    return deterministicPlan(text, opts.workspace);
  }
}

function buildBrief(opts, plan, feedback) {
  const research = clip(opts.researchText || '', 12000);
  const lines = [
    '用户任务：' + String(opts.userText || '').trim(),
    '',
    '执行目标：' + plan.goal,
    '计划：' + plan.steps.map((s, i) => (i + 1) + '. ' + s).join('；'),
    '验收要求：必须产生至少一个真实文件修改，并让项目验收命令退出码为 0。不要只写方案、说明或 TODO。',
  ];
  if (research) lines.push('', '研究结论（实施时吸收，不要整段复述）：', research);
  if (feedback) lines.push('', '上一轮失败证据（必须针对根因修复）：', clip(feedback, 6000));
  return lines.join('\n');
}

function formatAnswer(opts, plan, audit, execOutput, ledgerState) {
  const passed = !!(audit && audit.ok);
  const lines = [];
  lines.push(passed ? '已完成长任务闭环。' : '长任务未闭环。');
  lines.push('');
  lines.push('目标：' + plan.goal);
  lines.push('计划：');
  plan.steps.forEach((s, i) => lines.push((i + 1) + '. ' + s));
  lines.push('');
  lines.push('真实改动：');
  if (audit.changed.length) {
    for (const c of audit.changed.slice(0, 40)) lines.push('- ' + c.change + ' ' + c.path + (c.sha256 ? '（SHA-256 ' + c.sha256.slice(0, 16) + '…）' : ''));
  } else {
    lines.push('- 无文件变化');
  }
  lines.push('');
  lines.push('验收：' + (audit.verification.ok ? '通过' : '未通过'));
  lines.push('命令：' + (audit.verification.command || '无'));
  lines.push('退出码：' + (audit.verification.code == null ? '无' : audit.verification.code));
  if (audit.verification.output) lines.push('输出摘要：\n' + clip(audit.verification.output, 1800));
  if (ledgerState) lines.push('台账：' + ledgerState.id + '（' + ledgerState.status + '）');
  if (!audit.ok) {
    lines.push('');
    lines.push('完成门未通过：至少一个真实文件变化、预期文件存在、验收命令退出码 0，三项必须同时满足。');
    if (execOutput) lines.push('执行子智能体原始结论：\n' + clip(execOutput, 1800));
  }
  return lines.join('\n');
}

async function run(opts) {
  const o = opts || {};
  const workspace = path.resolve(o.workspace || store.workspace() || '.');
  const settings = o.settings || store.getSettings();
  const onTool = o.onTool;
  const trajectory = { id: 'p0-trajectory', status: 'running', title: '长任务轨迹', items: [] };
  const plan = await managerPlan(Object.assign({}, o, { workspace }));
  trajectory.items = initialTrajectory(plan).items;
  trajectoryEvent(onTool, trajectory);
  emit(onTool, 'p0-plan', '任务管理器', { 目标: plan.goal, 计划: plan.steps }, {
    ok: true,
    output: '目标：' + plan.goal + '\n计划：\n' + plan.steps.map((s, i) => (i + 1) + '. ' + s).join('\n'),
  });

  let led = null;
  try {
    led = ledger.create({
      title: plan.title,
      goal: plan.goal,
      plan: plan.steps,
      acceptance: plan.acceptance,
      risks: plan.risks || [],
      next: plan.steps[0] || '',
    }, settings, workspace);
    if (led.ok) emit(onTool, 'p0-ledger', '自动台账', { 任务: led.id, 验收: plan.acceptance.map(a => a.text) }, { ok: true, output: led.output });
  } catch (e) {
    emit(onTool, 'p0-ledger', '自动台账', { 错误: e.message }, { ok: false, output: '自动建账失败：' + e.message });
  }

  const before = auditor.snapshot(workspace);
  // 轮数、候选文件数、子任务输出上限全部来自设置；0 表示不限。
  // 不限轮数时必须自己兜底：连续两轮审计结果完全一致（没有任何新改动）就停，避免空转。
  const roundsSetting = Number(settings.p0MaxRounds);
  const maxRounds = roundsSetting > 0 ? Math.floor(roundsSetting) : Number.MAX_SAFE_INTEGER;
  const fileLimitSetting = Number(settings.p0FileLimit);
  let lastAudit = null;
  let lastExec = null;
  let feedback = '';
  let lastSignature = '';
  let stagnant = 0;
  // 任务预算：整段长任务最多能跑多少分钟（0=不限）。
  // 超了就停，并把“没跑完、因为超预算”如实写进结果，不假装收尾。
  const budgetMinutes = Math.max(0, Number(settings.p0MaxMinutes) || 0);
  const startedAt = Date.now();
  let budgetExceeded = false;

  for (let round = 1; round <= maxRounds; round++) {
    if (budgetMinutes > 0 && Date.now() - startedAt > budgetMinutes * 60000) {
      budgetExceeded = true;
      emit(onTool, 'p0-budget-' + round, '预算检查', { 上限分钟: budgetMinutes, 已用分钟: Math.round((Date.now() - startedAt) / 60000) }, {
        ok: false,
        output: '已超过任务时间预算 ' + budgetMinutes + ' 分钟，停止继续重试。可在设置里调大。',
      });
      break;
    }
    setTrajectory(trajectory, '执行', 'running', '第 ' + round + ' 轮执行子智能体');
    trajectoryEvent(onTool, trajectory);
    const files = selectFiles(workspace, String(o.userText || '') + '\n' + plan.steps.join('\n'), fileLimitSetting > 0 ? fileLimitSetting : 0);
    emit(onTool, 'p0-exec-' + round, '执行子智能体', {
      轮次: round, 候选文件: files, 计划: plan.steps,
    }, null);
    try {
      lastExec = await codeTask.run({
        task: buildBrief(o, plan, feedback),
        files,
        apply: true,
        review: true,
        verify: true,
        verify_task: plan.detect && plan.detect.task ? plan.detect.task : 'test',
        verify_command: plan.detect && plan.detect.command ? plan.detect.command : undefined,
        repair_attempts: Number(settings.codeTaskRepairAttempts) || 1,
      }, {
        complete: o.complete,
        base: o.base,
        settings,
        workspace,
        signal: o.signal,
        userText: o.userText,
        researchDone: true,
      });
    } catch (e) {
      lastExec = { ok: false, output: '执行子智能体异常：' + (e && e.message || e) };
    }
    emit(onTool, 'p0-exec-' + round, '执行子智能体', { 轮次: round }, {
      ok: !!(lastExec && lastExec.ok),
      output: clip(lastExec && lastExec.output, 5000),
    });

    setTrajectory(trajectory, '执行', lastExec && lastExec.ok ? 'done' : 'failed', lastExec && lastExec.output);
    setTrajectory(trajectory, '审计', 'running', '独立快照对比与命令复核');
    trajectoryEvent(onTool, trajectory);

    const after = auditor.snapshot(workspace);
    lastAudit = await auditor.audit({
      workspace,
      settings,
      before,
      after,
      task: plan.detect && plan.detect.task,
      command: plan.detect && plan.detect.command,
      expectedFiles: [],
    });
    // 完成门之前再跑一次确定性 Stop 钩子：审计通过不等于可以结束。
    // 钩子失败按 fail-closed 处理，宁可判未闭环，也不谎报完成。
    if (lastAudit.ok) {
      try {
        const stop = await hooks.stop({
          task: String(o.userText || ''),
          plan: plan.steps,
          changed: lastAudit.changed,
          verification: lastAudit.verification,
        }, { workspace, settings, signal: o.signal });
        if (stop.blocked) {
          lastAudit.ok = false;
          lastAudit.facts.push('Stop 钩子阻止完成：' + stop.reason);
        }
      } catch (e) {
        lastAudit.ok = false;
        lastAudit.facts.push('Stop 钩子执行失败，按 fail-closed 阻止：' + e.message);
      }
    }
    emit(onTool, 'p0-audit-' + round, '独立审计', {
      轮次: round, 改动: lastAudit.changed.map(x => x.change + ' ' + x.path),
      命令: lastAudit.verification.command,
    }, { ok: !!lastAudit.ok, output: lastAudit.facts.join('\n') + '\n' + clip(lastAudit.verification.output, 2500) });

    setTrajectory(trajectory, '审计', lastAudit.ok ? 'done' : 'failed', lastAudit.facts.join('；'));
    setTrajectory(trajectory, '验收', lastAudit.ok ? 'done' : 'failed', '退出码 ' + (lastAudit.verification.code == null ? '无' : lastAudit.verification.code));
    trajectoryEvent(onTool, trajectory);

    if (lastAudit.ok) break;
    // 不限轮数时的兜底：连续两轮审计结论一模一样（没改到任何新东西、命令结果也一样），
    // 说明再跑下去只是重复烧算力，直接收尾并如实标记“未闭环”。
    const signature = lastAudit.changed.map(x => x.change + ':' + x.path).sort().join('|')
      + '#' + (lastAudit.verification ? lastAudit.verification.code : '') + '#' + lastAudit.ok;
    if (signature === lastSignature) stagnant += 1; else stagnant = 0;
    lastSignature = signature;
    if (stagnant >= 2) {
      lastAudit.facts.push('连续 ' + (stagnant + 1) + ' 轮没有任何新进展，已停止重试（可在设置里调整轮数或候选文件数）');
      break;
    }
    feedback = (lastExec && lastExec.output ? lastExec.output + '\n\n' : '') + lastAudit.facts.join('\n') + '\n' + clip(lastAudit.verification.output, 4000);
  }

  // 台账只记录真实审计结果；A1 是文件事实，A2 是命令事实，二者分别验收。
  let ledgerState = led && led.state ? led.state : null;
  if (led && led.ok) {
    try {
      ledger.recordVerify(led.id, { acceptance_id: 'A1', task: 'audit' }, {
        ok: !!(lastAudit && lastAudit.changed.length),
        command: '',
        code: lastAudit && lastAudit.changed.length ? 0 : 1,
        output: lastAudit ? lastAudit.facts[0] : '没有审计结果',
      }, settings, workspace);
      if (lastAudit && lastAudit.verification) {
        ledger.recordVerify(led.id, { acceptance_id: 'A2', task: 'audit' }, lastAudit.verification, settings, workspace);
      }
      const st = ledger.status(led.id, settings, workspace);
      ledgerState = st && st.state ? st.state : ledgerState;
      if (lastAudit && lastAudit.ok) {
        const closed = ledger.close(led.id, settings, workspace);
        if (closed && closed.ok) ledgerState = closed.state;
      } else {
        ledger.checkpoint(led.id, {
          step: '审计未通过：完成门拦截', status: 'blocked',
          note: lastAudit ? lastAudit.facts.join('；') : '没有审计结果',
          evidence: lastAudit ? [clip(lastAudit.verification.output, 1200)] : [],
          next: '根据真实失败输出修复后重跑',
        }, settings, workspace);
        const st2 = ledger.status(led.id, settings, workspace);
        ledgerState = st2 && st2.state ? st2.state : ledgerState;
      }
    } catch (e) {
      ledgerState = ledgerState || { id: led.id, status: 'unknown' };
    }
  }

  const ok = !!(lastAudit && lastAudit.ok);
  if (ok) setTrajectory(trajectory, '执行', 'done', '已产生真实文件改动');
  trajectory.status = ok ? 'done' : 'failed';
  trajectoryEvent(onTool, trajectory);
  let answer = formatAnswer(o, plan, lastAudit || { changed: [], verification: { ok: false, command: '', code: null, output: '没有审计结果' } }, lastExec && lastExec.output, ledgerState);
  if (budgetExceeded) {
    answer = '**这次没有跑完，是撞到时间预算了。**\n\n'
      + '- 设置里的“长任务时间预算”是 ' + budgetMinutes + ' 分钟，实际已经用了 ' + Math.round((Date.now() - startedAt) / 60000) + ' 分钟。\n'
      + '- 上面这些是已经真实做出来的部分，剩下的没做完，不能说完成。\n'
      + '- 要继续就把预算调大，或者把任务拆小一点。\n\n'
      + answer;
  }
  return {
    ok,
    answer,
    tools: 4 + (lastAudit ? 1 : 0),
    trajectory,
    plan,
    audit: lastAudit,
    ledger: ledgerState,
    budgetExceeded,
  };
}

// 普通长任务入口：有可执行验收命令时自动建账，让 runTurn 的完成门能识别“未闭环”。
function ensureLedger(opts) {
  const o = opts || {};
  const text = String(o.userText || o.text || '');
  if (!isLongTask(text)) return null;
  const workspace = path.resolve(o.workspace || store.workspace() || '.');
  const settings = o.settings || store.getSettings();
  const det = auditor.detectAcceptance(workspace, text, settings);
  if (!det.command) return null;
  const plan = deterministicPlan(text, workspace);
  const r = ledger.create({
    title: plan.title,
    goal: plan.goal,
    plan: plan.steps,
    acceptance: plan.acceptance,
    next: plan.steps[0] || '',
  }, settings, workspace);
  return r && r.ok ? { id: r.id, state: r.state, plan } : null;
}

// 有真实验收命令的长任务不再只给提示词，而是直接进入独立编排器。
// 这样“模型忘了建账/忘了改文件/只写总结”都会被真实审计拦住。
function shouldAutoRun(opts) {
  const o = opts || {};
  const text = String(o.userText || o.text || '');
  if (!isLongTask(text)) return false;
  const workspace = path.resolve(o.workspace || store.workspace() || '.');
  const settings = o.settings || store.getSettings();
  const det = auditor.detectAcceptance(workspace, text, settings);
  return !!det.command;
}

module.exports = {
  run, ensureLedger, shouldAutoRun, shouldBridge, isImplementationRequest, isLongTask,
  managerPlan, deterministicPlan, selectFiles, acceptanceFor, formatAnswer,
};
