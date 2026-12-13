'use strict';

const research = require('../core/research');

function parseQuestions(text) {
  const raw = String(text || '');
  const m = raw.match(/\[[\s\S]*?\]/);
  if (m) {
    try {
      const arr = JSON.parse(m[0]);
      if (Array.isArray(arr)) {
        const qs = arr.map(x => String(x || '').trim()).filter(Boolean).slice(0, 5);
        if (qs.length) return qs;
      }
    } catch (_) {}
  }
  const lines = raw.split(/\r?\n/).map(s => s.replace(/^[\s\d.\-、*]+/, '').trim()).filter(s => s.length > 4);
  return lines.slice(0, 5);
}

function cleanAnswer(s) {
  return String(s || '').replace(/^\s*(最终答案|结论|答案)\s*[:：]\s*/i, '').trim();
}

module.exports = {
  name: 'deep_research',
  description: '自动跑一条子智能体研究链：planner 拆出 2-5 个子问题 → reader 分别联网检索并提炼带编号的证据 → 主模型汇总成最终答案。适合需要多来源核对的事实/项目研究；不要用它代替简单问答。',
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

    // 1) planner：把总问题拆成可独立检索的子问题
    let planner = '';
    try {
      planner = await ctx.complete(ctx.base, [
        { role: 'system', content: '你是研究规划子智能体。只输出一个 JSON 字符串数组，包含 2-' + Math.max(2, depth) + ' 个可独立检索、互不重复的子问题；不要解释，不要 Markdown。' },
        { role: 'user', content: '总问题：' + question + '\n请拆成 ' + depth + ' 个左右、能分别查证事实的子问题。' },
      ], fast, ctx.signal);
    } catch (e) {
      return { ok: false, output: 'planner 失败：' + e.message };
    }
    let questions = parseQuestions(planner).slice(0, depth);
    if (!questions.length) questions = [question];

    // 2) reader：每个子问题独立检索，保留真实 URL 和编号证据
    const evidence = [];
    const trace = ['planner: ' + questions.join(' | ')];
    for (let i = 0; i < questions.length; i++) {
      const q = questions[i];
      let r;
      try {
        r = await research.collect(q, {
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
      trace.push('reader[' + (i + 1) + '] ' + q + ' → ' + items.length + ' 条来源');
      if (items.length) evidence.push({ q, items });
    }
    if (!evidence.length) return { ok: false, output: 'reader 没有拿到可用证据：\n' + trace.join('\n') };

    const allItems = [];
    for (const e of evidence) for (const it of e.items) allItems.push(it);
    const sourceText = research.sourceBlock(allItems, {
      maxCharsPerItem: 1000,
      maxBytes: Math.max(5000, Math.round(Number(settings.ctx || 16384) * 0.85)),
    });

    // 3) 汇总：只允许基于编号证据回答，缺证据要说明
    let answer = '';
    try {
      answer = await ctx.complete(ctx.base, [
        { role: 'system', content: '你是主研究智能体。只能依据给出的编号证据回答；每个关键事实后用 [n] 标注来源；证据不足就明确说不足，不要编造。用简体中文，先结论后要点。' },
        { role: 'user', content: '总问题：' + question + '\n\n子问题与证据：\n' + sourceText + '\n\n请给最终答案。' },
      ], settings, ctx.signal);
    } catch (e) {
      return { ok: false, output: '汇总失败：' + e.message + '\n' + trace.join('\n') };
    }
    answer = cleanAnswer(answer);
    if (!answer) return { ok: false, output: '汇总没有产生正文\n' + trace.join('\n') };
    return { ok: true, output: answer + '\n\n---\n子智能体链路：\n' + trace.join('\n') };
  },
};
