'use strict';

const research = require('../core/research');

function cleanAnswer(s) {
  return String(s || '').replace(/^\s*(最终答案|结论|答案)\s*[:：]\s*/i, '').trim();
}

function pickJson(text) {
  const src = String(text || '').replace(/```(?:json)?/gi, '```').trim();
  const objStart = src.indexOf('{');
  const objEnd = src.lastIndexOf('}');
  if (objStart >= 0 && objEnd > objStart) {
    try { return JSON.parse(src.slice(objStart, objEnd + 1)); } catch (_) {}
  }
  const arrStart = src.indexOf('[');
  const arrEnd = src.lastIndexOf(']');
  if (arrStart >= 0 && arrEnd > arrStart) {
    try { return JSON.parse(src.slice(arrStart, arrEnd + 1)); } catch (_) {}
  }
  return null;
}

function asList(v) {
  if (Array.isArray(v)) return v.map(x => String(x || '').trim()).filter(Boolean);
  const s = String(v || '').trim();
  return s ? [s] : [];
}

function normalizePlan(raw, question, depth) {
  const parsed = pickJson(raw);
  const obj = parsed && !Array.isArray(parsed) && typeof parsed === 'object' ? parsed : {};
  const arr = Array.isArray(parsed) ? parsed : (Array.isArray(obj.subquestions) ? obj.subquestions : []);
  const subs = [];
  for (const item of arr) {
    if (typeof item === 'string') {
      const q = item.trim();
      if (q) subs.push({ question: q, purpose: '回答总问题中的一个可独立查证部分', expected_evidence: '至少一条可核对来源' });
      continue;
    }
    if (!item || typeof item !== 'object') continue;
    const q = String(item.question || item.q || '').trim();
    if (!q) continue;
    subs.push({
      question: q,
      purpose: String(item.purpose || item.why || '回答该子问题').trim(),
      expected_evidence: String(item.expected_evidence || item.evidence || '至少一条可核对来源').trim(),
    });
  }
  if (!subs.length) {
    subs.push({ question, purpose: '直接回答总问题', expected_evidence: '至少一条可核对来源' });
  }
  return {
    goal: String(obj.goal || question).trim(),
    scope: String(obj.scope || '').trim(),
    non_goals: asList(obj.non_goals || obj.nonGoals),
    subquestions: subs.slice(0, depth),
  };
}

module.exports = {
  name: 'deep_research',
  description: '自动跑一条子智能体研究链：planner 先写清研究目标/范围/非目标，并给每个子问题分配具体提炼目的与所需证据 → reader 分别联网检索并保留真实编号来源 → 主模型只基于证据汇总，最后做引用编号校验。适合需要多来源核对的事实/项目研究；不要用它代替简单问答。',
  parameters: {
    type: 'object',
    properties: {
      question: { type: 'string', description: '要研究的总问题' },
      depth: { type: 'integer', description: '拆出的子问题数量 2-5，默认 3' },
      max_sources: { type: 'integer', description: '每个子问题最多保留的网页证据，默认 6' },
    },
    required: ['question'],
  },
  async run(args, ctx) {
    const question = String(args.question || '').trim();
    if (!question) return { ok: false, output: 'question 不能为空' };
    if (typeof ctx.complete !== 'function' || !ctx.base) return { ok: false, output: '当前会话没有可用模型连接，不能启动子智能体研究链' };
    const settings = ctx.settings || {};
    const depthCap = Math.max(0, Number(settings.deepResearchDepth) || 0);
    const sourceCap = Math.max(0, Number(settings.deepResearchSources) || 0);
    const depth = Math.max(2, Math.min(depthCap > 0 ? depthCap : 100, Number(args.depth) || 3));
    const maxSources = Math.max(2, Math.min(sourceCap > 0 ? sourceCap : 1000, Number(args.max_sources) || 6));
    const fast = Object.assign({}, settings, { maxTokens: 600, deepThinking: false });

    // 1) planner：不只拆关键词，还要写清研究目的、范围和每个子问题需要的证据
    let plannerRaw = '';
    try {
      plannerRaw = await ctx.complete(ctx.base, [
        {
          role: 'system',
          content: '你是研究规划子智能体。只输出 JSON 对象，字段：goal（这次研究要回答的核心问题）、scope（必须覆盖的范围）、non_goals（明确不展开的内容数组）、subquestions（2-' + Math.max(2, depth) + ' 个对象，每项必须有 question、purpose、expected_evidence）。purpose 要写清这个子问题要支撑哪个具体判断；expected_evidence 要写清需要什么类型的一手证据。不要只写关键词，不要解释，不要 Markdown。',
        },
        { role: 'user', content: '总问题：' + question + '\n请拆成 ' + depth + ' 个左右、能分别查证事实的子问题，并明确每个子问题的提炼目的。' },
      ], fast, ctx.signal);
    } catch (e) {
      return { ok: false, output: 'planner 失败：' + e.message };
    }
    const plan = normalizePlan(plannerRaw, question, depth);
    const trace = [
      'planner 目标：' + plan.goal,
      'planner 范围：' + (plan.scope || '未单独声明'),
      'planner 非目标：' + (plan.non_goals.length ? plan.non_goals.join('；') : '无'),
    ];
    if (!plan.subquestions.length) return { ok: false, output: 'planner 没有给出可检索子问题\n' + trace.join('\n') };
    for (let i = 0; i < plan.subquestions.length; i++) {
      const s = plan.subquestions[i];
      trace.push('planner[' + (i + 1) + '] ' + s.question + '｜目的：' + s.purpose + '｜需要：' + s.expected_evidence);
    }

    // 2) reader：每个子问题独立检索，保留真实 URL 和编号证据
    const evidence = [];
    for (let i = 0; i < plan.subquestions.length; i++) {
      const s = plan.subquestions[i];
      let r;
      try {
        r = await research.collect(s.question, {
          fetchText: ctx.fetchText,
          settings,
          maxPages: Math.max(1, Number(settings.searchMaxPages) || 5),
          pages: Math.max(1, Number(settings.searchPages) || 2),
          budget: Math.max(12000, Number(settings.ctx || 16384) * 2),
        });
      } catch (e) {
        trace.push('reader[' + (i + 1) + '] 检索失败：' + e.message);
        continue;
      }
      const items = (r.items || []).slice(0, maxSources);
      trace.push('reader[' + (i + 1) + '] ' + s.question + ' → ' + items.length + ' 条来源');
      if (items.length) evidence.push({ sub: s, items });
    }
    if (!evidence.length) return { ok: false, output: 'reader 没有拿到可用证据：\n' + trace.join('\n') };

    const allItems = [];
    const seen = new Set();
    for (const e of evidence) {
      for (const it of e.items) {
        const key = String(it.url || '') || (String(it.title || '') + '|' + String(it.snippet || '').slice(0, 80));
        if (seen.has(key)) continue;
        seen.add(key);
        allItems.push(it);
      }
    }
    const sourceText = research.sourceBlock(allItems, {
      maxCharsPerItem: 1000,
      maxBytes: Math.max(5000, Math.round(Number(settings.ctx || 16384) * 0.85)),
    });

    // 3) 汇总：只允许基于编号证据回答，并把研究目的写进任务约束
    let answer = '';
    try {
      answer = await ctx.complete(ctx.base, [
        { role: 'system', content: '你是主研究智能体。只能依据给出的编号证据回答；每个关键事实后用 [n] 标注来源；证据不足就明确说不足，不要编造；证据冲突要说明分歧。按研究目标组织答案，不展开明确不做的范围。用简体中文，先结论后要点。' },
        {
          role: 'user',
          content: '研究目标：' + plan.goal +
            '\n研究范围：' + (plan.scope || '按总问题') +
            '\n明确不做：' + (plan.non_goals.length ? plan.non_goals.join('；') : '无') +
            '\n\n子问题与提炼目的：\n' + plan.subquestions.map((s, i) => (i + 1) + '. ' + s.question + '（目的：' + s.purpose + '；需要：' + s.expected_evidence + '）').join('\n') +
            '\n\n编号证据：\n' + sourceText +
            '\n\n请给最终答案。',
        },
      ], settings, ctx.signal);
    } catch (e) {
      return { ok: false, output: '汇总失败：' + e.message + '\n' + trace.join('\n') };
    }
    answer = cleanAnswer(answer);
    if (!answer) return { ok: false, output: '汇总没有产生正文\n' + trace.join('\n') };

    // 4) 引用校验：不把“看起来像有来源”当作已经核对
    const validation = research.validateAnswer(answer, allItems);
    const validationLine = validation.ok
      ? '引用校验：通过（' + (validation.cited.length ? '引用编号 ' + validation.cited.map(n => '[' + n + ']').join(' ') : '无引用需求') + '）'
      : '引用校验：未通过 → ' + validation.issues.join('；');

    return {
      ok: true,
      output: answer + '\n\n---\n' + validationLine + '\n\n子智能体链路：\n' + trace.join('\n'),
    };
  },
};
