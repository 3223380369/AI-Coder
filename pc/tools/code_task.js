'use strict';

const fs = require('fs');
const path = require('path');
const store = require('../core/store');
const auxModel = require('../core/auxmodel');
const project = require('./run_project');

function clean(s) {
  return String(s || '')
    .replace(/<analysis>[\s\S]*?<\/analysis>/gi, '')
    .replace(/<think[^>]*>[\s\S]*?<\/think>/gi, '')
    .replace(/^\s*(最终答案|结论|答案)\s*[:：]\s*/i, '')
    .trim();
}

function pickJson(text, kind) {
  const src = clean(text).replace(/```(?:json)?/gi, '```').trim();
  const starts = kind === 'array' ? ['['] : ['{'];
  for (const st of starts) {
    const i = src.indexOf(st);
    if (i < 0) continue;
    const end = kind === 'array' ? src.lastIndexOf(']') : src.lastIndexOf('}');
    if (end <= i) continue;
    try { return JSON.parse(src.slice(i, end + 1)); } catch (_) {}
  }
  return null;
}

function readSources(files, ws, cap) {
  const out = [];
  let total = 0;
  for (const f of (files || [])) {
    const rel = String(f || '').trim();
    if (!rel) continue;
    if (out.some(x => x.rel === rel)) continue;
    try {
      const text = store.readFile(rel, ws);
      const room = Math.max(0, cap - total);
      if (!room) { out.push({ rel, text: '', note: '已跳过：输入材料达到预算' }); continue; }
      const clipped = text.slice(0, room);
      out.push({ rel, text: clipped, note: clipped.length < text.length ? '已按工具输出预算截断' : '' });
      total += clipped.length;
    } catch (e) {
      out.push({ rel, text: '', note: '读取失败：' + e.message });
    }
  }
  return out;
}

function fileBlock(items) {
  return items.map(x => '\n### ' + x.rel + (x.note ? '（' + x.note + '）' : '') + '\n' + (x.text || '')).join('\n');
}

function applyFileList(files, ws) {
  const results = [];
  const root = path.resolve(ws);
  for (const f of files) {
    if (!f || !f.path) continue;
    if (path.isAbsolute(f.path)) { results.push({ path: f.path, ok: false, error: '拒绝绝对路径' }); continue; }
    const full = path.resolve(root, f.path);
    if (full !== root && !full.startsWith(root + path.sep)) { results.push({ path: f.path, ok: false, error: '路径越界' }); continue; }
    try {
      if (fs.existsSync(full)) fs.copyFileSync(full, full + '.bak-' + Date.now());
      store.writeFile(f.path, f.content, root);
      results.push({ path: f.path, ok: true });
    } catch (e) {
      results.push({ path: f.path, ok: false, error: e.message });
    }
  }
  return results;
}

function mergeFiles(current, incoming) {
  const out = current.slice();
  for (const f of incoming) {
    const i = out.findIndex(x => x.path === f.path);
    if (i >= 0) out[i] = f;
    else out.push(f);
  }
  return out;
}

function clip(text, cap) {
  const s = String(text || '');
  return cap > 0 ? s.slice(0, cap) : s;
}

// 代码子任务独立路由：只有显式选择了 coder 槽且文件存在时才离开主模型；
// 否则保持原有主模型路径，避免“设置了但没真正走”的假配置。
function coderConfigured(settings) {
  const s = settings || {};
  if (String(s.coderEngine || 'auto') === 'main') return false;
  return !!String(s.coderModel || '').trim();
}

function coderBudget(settings, fallback) {
  const v = Number((settings || {}).coderMaxTokens);
  if (Number.isFinite(v) && v !== 0) return v;
  return fallback;
}

// 单文件小任务不该因为没有 package.json/pyproject.toml 就被判“无法验收”。
// 只在“本次实际写入了唯一入口文件”时推断运行命令，避免猜错多文件项目。
function suggestRunCommand(files) {
  const list = (files || []).filter(f => f && f.path);
  if (list.length !== 1) return '';
  const rel = String(list[0].path).replace(/\\/g, '/');
  if (!/^[A-Za-z0-9_./\-\u4e00-\u9fa5]+$/.test(rel)) return '';
  const ext = path.extname(rel).toLowerCase();
  if (ext === '.py') return 'python "' + rel + '"';
  if (ext === '.js') return 'node "' + rel + '"';
  if (ext === '.mjs' || ext === '.cjs') return 'node "' + rel + '"';
  if (ext === '.ts') return 'npx tsx "' + rel + '"';
  if (ext === '.rb') return 'ruby "' + rel + '"';
  if (ext === '.php') return 'php "' + rel + '"';
  return '';
}

async function askCode(ctx, settings, subSettings, system, user, fallbackTokens) {
  if (!coderConfigured(settings)) {
    return ctx.complete(ctx.base, [
      { role: 'system', content: system },
      { role: 'user', content: user },
    ], subSettings, ctx.signal);
  }
  return auxModel.chat('coder', [{ type: 'text', text: user }], settings, {
    system,
    maxTokens: coderBudget(settings, fallbackTokens),
    temperature: 0,
  });
}

module.exports = {
  name: 'code_task',
  _suggestRunCommand: suggestRunCommand,
  description: '运行代码子智能体链：planner 先给出严谨目标/验收标准，coder 产出可直接落地的完整文件，reviewer 独立挑错；默认只给方案不改文件，apply=true 才写入。验收失败时会把真实错误交给修复子智能体并复验，最终仍失败会明确返回失败。适合跨文件改动、重构、修 bug、写测试；简单问答不要用。',
  parameters: {
    type: 'object',
    properties: {
      task: { type: 'string', description: '要完成的代码任务、约束和验收标准' },
      files: { type: 'array', items: { type: 'string' }, description: '可选，需要一起看的相对工作区文件路径（建议 1-8 个）' },
      apply: { type: 'boolean', description: '是否把 coder 给出的文件直接写入工作区，默认 false；写入前会保留 .bak 备份' },
      force: { type: 'boolean', description: 'reviewer 判定 needs_fix 时仍强制写入，默认 false' },
      review: { type: 'boolean', description: '是否运行 reviewer 子智能体，默认 true' },
      verify: { type: 'boolean', description: 'apply=true 后是否自动沙盒跑测试/构建做真实验收，默认 true' },
      verify_task: { type: 'string', enum: ['test', 'build', 'typecheck', 'lint', 'run'], description: '自动验收的任务类型，默认 test；单文件小任务用 run' },
      verify_command: { type: 'string', description: '可选，显式验收命令；不传时按生成的唯一入口文件或项目清单自动推断' },
      repair_attempts: { type: 'integer', minimum: 0, description: '验收失败后自动让修复子智能体按真实错误修几轮，默认取设置里的代码任务自动修复轮数' },
    },
    required: ['task'],
  },
  async run(args, ctx) {
    const task = String(args.task || '').trim();
    if (!task) return { ok: false, output: 'task 不能为空' };
    if (typeof ctx.complete !== 'function' || !ctx.base) return { ok: false, output: '当前会话没有可用模型连接，不能启动代码子智能体链' };

    const settings = ctx.settings || {};
    const ws = ctx.workspace || store.workspace();
    const capRaw = Number(settings.toolOutputCap);
    const cap = capRaw > 0 ? capRaw : Number.MAX_SAFE_INTEGER;
    const sources = readSources(args.files, ws, cap);
    const trace = [];
    // 代码生成必须是确定性任务：不能继承聊天的高温采样，否则小模型容易复读、跑飞。
    const subSettings = Object.assign({}, settings, { deepThinking: false, temperature: 0 });

    // 1) planner：把任务变成明确目标、步骤和验收标准，避免 coder 凭感觉改
    let plan = null;
    try {
      const raw = await askCode(
        ctx,
        settings,
        subSettings,
        '你是代码任务规划子智能体。只输出 JSON 对象，字段：goal（一句话目标）、steps（3-6 条执行步骤）、acceptance（2-5 条可验证的验收标准）、risks（0-3 条风险）。不要写代码，不要解释，不要 Markdown。',
        '任务：' + task + fileBlock(sources),
        900
      );
      plan = pickJson(raw, 'object');
      if (!plan || typeof plan !== 'object') {
        plan = { goal: clean(raw).slice(0, 400), steps: [], acceptance: [], risks: [] };
        trace.push('planner 未返回合法 JSON，已保留原文摘要');
      } else {
        trace.push('planner 目标：' + String(plan.goal || '').slice(0, 300));
      }
    } catch (e) {
      return { ok: false, output: 'planner 失败：' + e.message };
    }

    // 2) coder：只依据任务、规划、输入材料产出完整文件；默认不改盘
    let code = null;
    try {
      const raw = await askCode(
        ctx,
        settings,
        subSettings,
        '你是代码实现子智能体。只输出 JSON 对象，字段：summary（改了什么）、files（数组，每项 {path,content}，content 必须是完整文件内容，不是 diff）、notes（需要用户知道的事）。路径必须相对于工作区；不要写绝对路径；不要编造未提供的文件内容。本轮只做最小可运行改动：最多 2 个文件，优先 1 个文件；单个文件尽量控制在 200 行以内，不要生成完整框架、示例库或大段演示代码。',
        '任务：' + task + '\n\n规划：\n' + JSON.stringify(plan) + fileBlock(sources),
        -1
      );
      code = pickJson(raw, 'object');
      if (!code || !Array.isArray(code.files)) {
        return { ok: false, output: 'coder 没有返回合法的 files JSON；未改任何文件。\n规划：' + JSON.stringify(plan) + '\n原始输出：' + clean(raw).slice(0, 2000) };
      }
    } catch (e) {
      return { ok: false, output: 'coder 失败：' + e.message };
    }

    const files = code.files.map(f => ({
      path: String((f && f.path) || '').trim(),
      content: String((f && f.content) != null ? f.content : ''),
    })).filter(f => f.path);
    trace.push('coder 产出：' + (files.map(f => f.path).join(', ') || '无文件'));
    if (!files.length) return { ok: false, output: 'coder 返回了空文件列表；未改任何文件。\n规划：' + JSON.stringify(plan) };;

    // 3) reviewer：独立检查正确性、边界、回归和验收标准
    let review = null;
    if (args.review !== false) {
      try {
        const raw = await askCode(
          ctx,
          settings,
          subSettings,
          '你是独立代码审查子智能体。只审查“候选新文件”，不要拿当前磁盘上的旧文件否定候选。只输出 JSON 对象，字段：verdict（pass 或 needs_fix）、issues（数组，每项一句话指出文件/行为/风险）、missing（数组，缺失的测试或边界）、suggestions（数组）。不要重写全部代码，不要讨好实现者；候选文件已满足目标就判 pass。',
          '任务与验收：' + task + '\n规划：' + JSON.stringify(plan) + '\n候选新文件（这是将要写入的完整文件，只审查它）：' + JSON.stringify(files),
          1200
        );
        review = pickJson(raw, 'object');
        if (review) trace.push('reviewer：' + String(review.verdict || 'unknown') + '，问题 ' + (Array.isArray(review.issues) ? review.issues.length : 0) + ' 条');
        else trace.push('reviewer 未返回合法 JSON，已跳过结构化审查');
      } catch (e) {
        trace.push('reviewer 失败：' + e.message);
      }
    }

    let applied = [];
    const reviewNeedsFix = !!(review && String(review.verdict || '').toLowerCase() === 'needs_fix');
    const blockedByReview = args.apply === true && reviewNeedsFix && args.force !== true;
    const appliedOk = () => applied.filter(x => x.ok).length;
    if (blockedByReview) {
      trace.push('写入暂缓：reviewer 判定 needs_fix；确认风险后传 force=true 再写');
    } else if (args.apply === true) {
      applied = applyFileList(files, ws);
      trace.push('写入：' + appliedOk() + '/' + applied.length);
    }

    let verification = null;
    let currentFiles = files.slice();
    let envMissing = false;
    const repairs = [];
    if (args.apply === true && applied.some(x => x.ok) && args.verify !== false) {
      if (!(ctx.settings && ctx.settings.allowCodeExec)) {
        trace.push('自动验收跳过：设置里未允许沙盒执行');
      } else {
        const verifyOnce = async (label) => {
          const task = String(args.verify_task || 'test');
          // 只产出一个入口文件时（脚本、小游戏、单文件程序），即使验收类型写的是 test，
          // 也要退到“直接运行这个文件”来验，否则没有测试框架的项目永远判失败。
          const singleRun = (task !== 'test' && task !== 'build' && task !== 'typecheck' && task !== 'lint')
            ? ''
            : (currentFiles.length === 1 ? suggestRunCommand(currentFiles) : '');
          const command = String(args.verify_command || '').trim()
            || (task === 'run' || task === 'start' ? suggestRunCommand(currentFiles) : singleRun);
          const r = await project.run({
            task,
            command: command || undefined,
            timeout_sec: Number(ctx.settings && ctx.settings.testTimeoutSec) || 900,
          }, ctx);
          trace.push(label + '：' + (r.ok ? '通过' : '失败') + (r.code != null ? '（exit ' + r.code + '）' : ''));
          return r;
        };
        try {
          verification = await verifyOnce('初次验收');
          // 沙盒里没有这个解释器（python/node 未安装）时，再让修复子智能体改代码也没用，
          // 只会白跑几轮重写文件。这里直接停手，并把“没验收成”的原因写在结果里。
          envMissing = !!(verification && verification.code === 127 && /not found/i.test(String(verification.output || '')));
          if (envMissing) trace.push('沙盒里没有验收所需的解释器，已跳过自动修复，避免空转重写文件');
        } catch (e) {
          trace.push('自动验收异常：' + e.message);
        }

        // 4) 修复闭环：只依据真实失败输出修复，避免“生成完就算完成”。
        const rawLimit = args.repair_attempts != null ? Number(args.repair_attempts) : Number(ctx.settings && ctx.settings.codeTaskRepairAttempts);
        const repairLimit = Number.isFinite(rawLimit) ? Math.max(0, rawLimit) : 0;
        if (verification && !verification.ok && verification.command && repairLimit > 0 && !envMissing) {
          for (let attempt = 1; attempt <= repairLimit; attempt++) {
            const feedback = clip(verification.output || '', cap);
            const currentSources = readSources(currentFiles.map(f => f.path), ws, cap);
            let fixed = null;
            try {
              const raw = await askCode(
                ctx,
                settings,
                subSettings,
                '你是代码修复子智能体。你的唯一目的是根据真实失败输出定位根因并做最小必要修复，让验收命令通过；不要重新设计项目，不要猜测未出现的错误，不要只给建议。只输出 JSON 对象，字段：summary（根因与修复）、files（数组，每项 {path,content}，content 必须是修改后的完整文件）、notes（仍需用户处理的事）。只改必要文件，保留已通过的行为。',
                '任务：' + task +
                  '\n\n目标与验收：' + JSON.stringify(plan) +
                  '\n\nreviewer 问题：' + JSON.stringify(review || {}) +
                  '\n\n验收命令：' + verification.command +
                  '\n退出码：' + verification.code +
                  '\n真实失败输出：\n' + feedback +
                  '\n\n当前相关文件：' + fileBlock(currentSources),
                -1
              );
              fixed = pickJson(raw, 'object');
            } catch (e) {
              trace.push('第 ' + attempt + ' 轮修复子智能体失败：' + e.message);
              break;
            }
            if (!fixed || !Array.isArray(fixed.files) || !fixed.files.length) {
              trace.push('第 ' + attempt + ' 轮修复未返回可落地文件；停止自动修复');
              break;
            }
            const fixFiles = fixed.files.map(f => ({
              path: String((f && f.path) || '').trim(),
              content: String((f && f.content) != null ? f.content : ''),
            })).filter(f => f.path);
            if (!fixFiles.length) {
              trace.push('第 ' + attempt + ' 轮修复文件路径为空；停止自动修复');
              break;
            }
            const fixApplied = applyFileList(fixFiles, ws);
            currentFiles = mergeFiles(currentFiles, fixFiles);
            repairs.push({ attempt, summary: String(fixed.summary || '').slice(0, 300), applied: fixApplied });
            trace.push('第 ' + attempt + ' 轮修复：' + fixApplied.filter(x => x.ok).length + '/' + fixApplied.length + ' 个文件写入；' + String(fixed.summary || '').slice(0, 200));
            if (!fixApplied.some(x => x.ok)) break;
            try {
              verification = await verifyOnce('第 ' + attempt + ' 轮修复后验收');
            } catch (e) {
              trace.push('第 ' + attempt + ' 轮复验异常：' + e.message);
              break;
            }
            if (verification && verification.ok) break;
          }
        }
      }
    }

    const out = [
      '目标：' + String(plan.goal || '').slice(0, 500),
      '规划：' + (Array.isArray(plan.steps) ? plan.steps.map((s, i) => (i + 1) + '. ' + s).join('\n') : '无'),
      '验收：' + (Array.isArray(plan.acceptance) ? plan.acceptance.map(s => '- ' + s).join('\n') : '无'),
      '实现摘要：' + String(code.summary || '').slice(0, 600),
      '产出文件：' + (files.map(f => f.path + '（' + f.content.length + ' 字符）').join(', ') || '无'),
    ];
    if (review) out.push('审查：' + JSON.stringify(review));
    if (applied.length) out.push('写入结果：' + JSON.stringify(applied));
    if (blockedByReview) out.push('未落地：reviewer 判定 needs_fix，当前只是候选方案；审核后如需强制写入，传 force=true。');
    else if (args.apply === true && appliedOk() === 0) out.push('未落地：写入阶段没有成功修改任何文件。');
    if (repairs.length) out.push('自动修复：' + repairs.map(x => '第 ' + x.attempt + ' 轮 ' + x.summary).join('；'));
    if (verification) out.push('自动验收（' + (verification.ok ? '通过' : '未通过') + '）：\n' + String(verification.output || '').slice(0, 6000));
    if (envMissing) out.push('说明：文件已经写入工作区，但沙盒里没有验收所需的解释器（命令不存在），这一步没能真跑起来验证；建议在本机手动运行确认，或先在沙盒里装好对应运行时。');
    if (!args.apply) out.push('未写盘：如需落地，显式传 apply=true；建议先看 reviewer 的问题。');
    out.push('子智能体链路：\n' + trace.join('\n'));

    // 只要用户要求落地，就必须真的写成功；reviewer 拦截、写盘全失败、真实验收失败都算未完成。
    const applyFailed = args.apply === true && (blockedByReview || appliedOk() === 0);
    const verifyExpected = args.apply === true && appliedOk() > 0 && args.verify !== false && !!(ctx.settings && ctx.settings.allowCodeExec);
    const verifyFailed = verifyExpected && (!verification || !verification.ok);
    return { ok: !(applyFailed || verifyFailed), output: out.join('\n\n') };
  },
};
