'use strict';

const research = require('../core/research');
const auxModel = require('../core/auxmodel');
const researchProfile = require('../core/research-profile');

// 只有问题本身在找论文/文献时才开学术源；文档、API、产品类问题不应被 arXiv/OpenAlex 论文凑数。
const ACADEMIC_INTENT = /论文|文献|学术|预印本|研究综述|文献综述|引用分析|文献计量|paper|papers|preprint|arxiv|semantic scholar|citation|literature|survey|benchmark|research paper/i;

function wantsAcademic(...parts) {
  return ACADEMIC_INTENT.test(parts.filter(Boolean).join(' '));
}

function mapLimit(items, limit, fn) {
  const list = Array.isArray(items) ? items : [];
  const results = new Array(list.length);
  let cursor = 0;
  const workers = Array.from({ length: Math.min(Math.max(1, limit), list.length) }, async () => {
    while (true) {
      const i = cursor++;
      if (i >= list.length) return;
      results[i] = await fn(list[i], i);
    }
  });
  return Promise.all(workers).then(() => results);
}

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

function normalizeGaps(raw, max) {
  const parsed = pickJson(raw);
  const obj = parsed && !Array.isArray(parsed) && typeof parsed === 'object' ? parsed : {};
  const list = Array.isArray(parsed) ? parsed : (Array.isArray(obj.gaps) ? obj.gaps : (Array.isArray(obj.subquestions) ? obj.subquestions : []));
  const out = [];
  for (const item of list) {
    if (typeof item === 'string') {
      const q = item.trim();
      if (q) out.push({ question: q, search_query: q, reason: '补充证据' });
      continue;
    }
    if (!item || typeof item !== 'object') continue;
    const question = String(item.question || item.q || '').trim();
    const search_query = String(item.search_query || item.searchQuery || item.query || question).trim();
    if (!question || !search_query) continue;
    out.push({
      question,
      search_query,
      reason: String(item.reason || item.why || item.gap || '补充证据').trim(),
    });
  }
  return out.slice(0, Math.max(1, max));
}

function gapSummary(plan, evidence) {
  const lines = [];
  for (let i = 0; i < plan.subquestions.length; i++) {
    const s = plan.subquestions[i];
    const hit = evidence.find(e => e.sub === s);
    const items = hit ? hit.items : [];
    lines.push(
      `${i + 1}. 子问题：${s.question}\n` +
      `   目的：${s.purpose}\n` +
      `   需要证据：${s.expected_evidence}\n` +
      `   已拿到：${items.length} 条` +
      (items.length ? '\n   来源标题：' + items.slice(0, 4).map(x => String(x.title || '').slice(0, 120)).join('；') : '')
    );
  }
  return lines.join('\n');
}

function normalizePlan(raw, question, depth) {
  const parsed = pickJson(raw);
  const obj = parsed && !Array.isArray(parsed) && typeof parsed === 'object' ? parsed : {};
  const arr = Array.isArray(parsed) ? parsed : (Array.isArray(obj.subquestions) ? obj.subquestions : []);
  const subs = [];
  for (const item of arr) {
    if (typeof item === 'string') {
      const q = item.trim();
      if (q) subs.push({ question: q, search_query: q, purpose: '回答总问题中的一个可独立查证部分', expected_evidence: '至少一条可核对来源' });
      continue;
    }
    if (!item || typeof item !== 'object') continue;
    const q = String(item.question || item.q || '').trim();
    if (!q) continue;
    subs.push({
      question: q,
      search_query: String(item.search_query || item.searchQuery || item.query || q).trim() || q,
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
  description: '自动跑一条子智能体研究链：planner 写清目标/范围/非目标与每个子问题所需证据 → 多路 reader 并行检索并保留真实编号来源 → 缺口分析补搜 → 主模型只基于证据汇总 → 引用编号校验。预算按机器/模型能力动态推导，也可由用户覆盖；适合需要多来源核对的事实/项目研究，不要用它代替简单问答。',
  parameters: {
    type: 'object',
    properties: {
      question: { type: 'string', description: '要研究的总问题' },
      depth: { type: 'integer', minimum: 2, description: '拆出的子问题数量；不传则按研究预设/机器能力动态推导，没有隐藏上限' },
      max_sources: { type: 'integer', minimum: 2, description: '每个子问题保留的证据数；不传则动态推导，可由用户设置覆盖' },
      preset: { type: 'string', enum: ['auto', 'fast', 'deep', 'ultra'], description: '研究档位；auto 按机器/模型能力动态推荐' },
      concurrency: { type: 'integer', minimum: 1, description: '同时跑多少个子问题 reader；不传或 0 用动态推荐' },
      gap_rounds: { type: 'integer', minimum: 0, description: '缺口补搜轮数；0 关闭，不传用研究预设' },
      gap_queries: { type: 'integer', minimum: 1, description: '每轮最多生成多少补搜问题；不传用研究预设' },
      citation_repair_attempts: { type: 'integer', minimum: 0, description: '引用校验失败后自动修复几轮，默认取设置里的研究引用修复轮数' },
    },
    required: ['question'],
  },
  async run(args, ctx) {
    const question = String(args.question || '').trim();
    if (!question) return { ok: false, output: 'question 不能为空' };
    if (typeof ctx.complete !== 'function' || !ctx.base) return { ok: false, output: '当前会话没有可用模型连接，不能启动子智能体研究链' };
    const settings = ctx.settings || {};
    const profile = researchProfile.resolve(settings, args);
    const depth = profile.depth;
    const maxSources = profile.sources;
    // 规划 JSON 会随子问题数量变长，预算跟着深度走，避免多子问题被 600 token 截断。
    const fast = Object.assign({}, settings, { maxTokens: Math.max(600, depth * 220), deepThinking: false });

    // 1) planner：不只拆关键词，还要写清研究目的、范围和每个子问题需要的证据
    let plannerRaw = '';
    let plannerEngine = '主模型';
    let plannerFallback = '';
    if (settings.searchModel && String(settings.searchPlanner || 'auto') !== 'main') {
      try {
        plannerRaw = await auxModel.planSearch(question, depth, settings);
        if (plannerRaw) plannerEngine = 'Fathom-Search 辅助模型';
      } catch (e) {
        plannerFallback = '搜索辅助模型不可用，回退主模型：' + (e.message || e);
      }
    }
    try {
      if (!plannerRaw) {
        plannerRaw = await ctx.complete(ctx.base, [
          {
            role: 'system',
            content: '你是研究规划子智能体。只输出 JSON 对象，字段：goal（这次研究要回答的核心问题）、scope（必须覆盖的范围）、non_goals（明确不展开的内容数组）、subquestions（2-' + Math.max(2, depth) + ' 个对象，每项必须有 question、search_query、purpose、expected_evidence）。question 是自然语言子问题；search_query 是给搜索引擎的 2-8 个短关键词，不要问句，专有名词保留原文，查版本/发布时带上 release/version 等词并优先官方来源；purpose 要写清这个子问题要支撑哪个具体判断；expected_evidence 要写清需要什么类型的一手证据。不要只写关键词，不要解释，不要 Markdown。',
          },
          { role: 'user', content: '总问题：' + question + '\n请拆成 ' + depth + ' 个左右、能分别查证事实的子问题，为每个子问题另给一个搜索引擎友好的短检索词，并明确每个子问题的提炼目的。' },
        ], fast, ctx.signal);
      }
    } catch (e) {
      return { ok: false, output: 'planner 失败：' + e.message };
    }
    const plan = normalizePlan(plannerRaw, question, depth);
    const trace = [
      '研究档位：' + profile.reason,
      '研究预算：深度 ' + depth + ' · 每子问题来源 ' + maxSources + ' · 并发 ' + profile.concurrency + ' · 缺口轮 ' + profile.gapRounds + ' · 每轮补搜 ' + profile.gapQueries,
      '学术源：按子问题意图过滤（找论文才开，查文档/产品不开）',
      'planner 引擎：' + plannerEngine,
      'planner 目标：' + plan.goal,
      'planner 范围：' + (plan.scope || '未单独声明'),
      'planner 非目标：' + (plan.non_goals.length ? plan.non_goals.join('；') : '无'),
    ];
    if (plannerFallback) trace.push(plannerFallback);
    if (!plan.subquestions.length) return { ok: false, output: 'planner 没有给出可检索子问题\n' + trace.join('\n') };
    for (let i = 0; i < plan.subquestions.length; i++) {
      const s = plan.subquestions[i];
      trace.push('planner[' + (i + 1) + '] ' + s.question + '｜检索词：' + s.search_query + '｜目的：' + s.purpose + '｜需要：' + s.expected_evidence);
    }

    // 2) reader：多个子问题并行检索，保留真实 URL 和编号证据；并发由能力档位/用户设置决定
    const evidence = [];
    const readResults = await mapLimit(plan.subquestions, profile.concurrency, async (s, i) => {
      try {
        const r = await research.collect(s.search_query, {
          fetchText: ctx.fetchText,
          settings,
          maxPages: profile.maxPages,
          pages: profile.pages,
          maxResults: maxSources,
          budget: profile.budget,
          academic: wantsAcademic(s.question, s.search_query, s.expected_evidence),
        });
        return { i, s, items: (r.items || []).slice(0, maxSources), error: '' };
      } catch (e) {
        return { i, s, items: [], error: e.message || String(e) };
      }
    });
    for (const r of readResults) {
      if (r.error) {
        trace.push('reader[' + (r.i + 1) + '] 检索失败：' + r.error);
        continue;
      }
      trace.push('reader[' + (r.i + 1) + '] ' + r.s.question + '（检索：' + r.s.search_query + '）→ ' + r.items.length + ' 条来源');
      if (r.items.length) evidence.push({ sub: r.s, items: r.items });
    }
    if (!evidence.length) return { ok: false, output: 'reader 没有拿到可用证据：\n' + trace.join('\n') };

    // 2b) 缺口分析：对照每个子问题的 expected_evidence，生成补搜问题再查一轮；轮数和数量都可配
    const searched = new Set(plan.subquestions.map(s => String(s.search_query || '').toLowerCase()));
    for (let round = 1; round <= profile.gapRounds; round++) {
      let gaps = [];
      try {
        const gapRaw = await ctx.complete(ctx.base, [
          {
            role: 'system',
            content: '你是研究缺口分析子智能体。只输出 JSON 对象：{"gaps":[{"question":"缺口子问题","search_query":"2-8 个检索词","reason":"缺什么证据"}]}。对照每个子问题的 expected_evidence 与已拿到来源，找出仍未覆盖、互相矛盾或需要一手来源的事实。最多 ' + profile.gapQueries + ' 个；没有真实缺口就输出 {"gaps":[]}，不要为了凑数重复已检索词，不要解释，不要 Markdown。',
          },
          {
            role: 'user',
            content: '总问题：' + question +
              '\n研究目标：' + plan.goal +
              '\n当前覆盖情况：\n' + gapSummary(plan, evidence) +
              '\n已检索词：' + Array.from(searched).join('；'),
          },
        ], Object.assign({}, fast, { maxTokens: Math.max(500, profile.gapQueries * 140) }), ctx.signal);
        gaps = normalizeGaps(gapRaw, profile.gapQueries)
          .filter(g => !searched.has(String(g.search_query || '').toLowerCase()));
      } catch (e) {
        trace.push('gap[' + round + '] 缺口分析失败：' + e.message);
        break;
      }
      if (!gaps.length) {
        trace.push('gap[' + round + '] 没有发现需要补搜的缺口');
        break;
      }
      for (const g of gaps) {
        searched.add(String(g.search_query || '').toLowerCase());
        plan.subquestions.push({
          question: g.question,
          search_query: g.search_query,
          purpose: '补足：' + g.reason,
          expected_evidence: g.reason,
        });
      }
      trace.push('gap[' + round + '] 发现 ' + gaps.length + ' 个缺口：' + gaps.map(g => g.search_query).join('；'));
      const gapResults = await mapLimit(gaps, profile.concurrency, async (g, i) => {
        try {
          const r = await research.collect(g.search_query, {
            fetchText: ctx.fetchText,
            settings,
            maxPages: profile.maxPages,
            pages: profile.pages,
            maxResults: maxSources,
            budget: profile.budget,
            academic: wantsAcademic(g.question, g.search_query, g.reason),
          });
          return { i, g, items: (r.items || []).slice(0, maxSources), error: '' };
        } catch (e) {
          return { i, g, items: [], error: e.message || String(e) };
        }
      });
      for (const r of gapResults) {
        if (r.error) {
          trace.push('gap[' + round + '][' + (r.i + 1) + '] 补搜失败：' + r.error);
          continue;
        }
        trace.push('gap[' + round + '][' + (r.i + 1) + '] ' + r.g.search_query + ' → ' + r.items.length + ' 条来源');
        if (r.items.length) {
          evidence.push({
            sub: { question: r.g.question, purpose: '补足：' + r.g.reason, expected_evidence: r.g.reason },
            items: r.items,
          });
        }
      }
    }
    // 缺口轮可能没有新增证据，但原有证据仍可汇总；只有完全没有任何证据才失败。
    if (!evidence.length) return { ok: false, output: '缺口补搜后仍没有可用证据：\n' + trace.join('\n') };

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
      maxCharsPerItem: profile.snippetChars,
      maxBytes: Math.max(5000, Math.round(Number(settings.ctx || 16384) * 0.85)),
    });
    trace.push('证据汇总：' + allItems.length + ' 条去重来源');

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
    let validation = research.validateAnswer(answer, allItems);
    const repairs = [];
    const rawLimit = args.citation_repair_attempts != null
      ? Number(args.citation_repair_attempts)
      : Number(settings.researchCitationRepairAttempts);
    const repairLimit = Number.isFinite(rawLimit) ? Math.max(0, rawLimit) : 0;
    for (let attempt = 1; attempt <= repairLimit && !validation.ok; attempt++) {
      let fixed = '';
      try {
        fixed = await ctx.complete(ctx.base, [
          {
            role: 'system',
            content: '你是引用修复子智能体。唯一任务是修正引用标注，不改变事实：为每个有证据支持的事实句尾加 [n]，没有证据支持的句子必须删除或改写为“证据不足”；不要新增证据里没有的结论，不要解释，只输出修复后的完整答案。',
          },
          {
            role: 'user',
            content: '校验问题：' + validation.issues.join('；') +
              '\n\n待修复答案：\n' + answer +
              '\n\n可用编号证据：\n' + sourceText +
              '\n\n请输出修复后的答案。只能使用上面实际存在的编号。',
          },
        ], Object.assign({}, settings, { maxTokens: Math.max(700, Number(settings.maxTokens) || 700), deepThinking: false }), ctx.signal);
      } catch (e) {
        trace.push('引用修复第 ' + attempt + ' 轮失败：' + e.message);
        break;
      }
      fixed = cleanAnswer(fixed);
      if (!fixed) {
        trace.push('引用修复第 ' + attempt + ' 轮为空；停止');
        break;
      }
      answer = fixed;
      validation = research.validateAnswer(answer, allItems);
      repairs.push({ attempt, ok: validation.ok });
      trace.push('引用修复第 ' + attempt + ' 轮：' + (validation.ok ? '通过' : '未通过（' + validation.issues.join('；') + '）'));
      if (validation.ok) break;
    }
    const validationLine = validation.ok
      ? '引用校验：通过（' + (validation.cited.length ? '引用编号 ' + validation.cited.map(n => '[' + n + ']').join(' ') : '无引用需求') + '）'
      : '引用校验：未通过 → ' + validation.issues.join('；');

    // 返回可点击的来源清单，和正文里的 [n] 一一对应；不能只返回一段文字，否则 UI 无法展示引用。
    const sources = allItems.map((it, i) => ({
      n: i + 1,
      title: String(it.title || it.url || '来源'),
      url: String(it.url || ''),
      source: String(it.source || ''),
      snippet: String(it.snippet || '').slice(0, 400),
      score: Number(it.score) || 0,
      domain: String(it.domain || ''),
      createdAt: String(it.createdAt || ''),
    }));
    return {
      ok: validation.ok,
      output: answer + '\n\n---\n' + validationLine + '\n\n子智能体链路：\n' + trace.join('\n')
        + (repairs.length ? '\n引用修复：' + repairs.map(x => '第 ' + x.attempt + ' 轮 ' + (x.ok ? '通过' : '未通过')).join('；') : ''),
      validation,
      sources,
      ledger: { query: question, sources: [], items: sources, issues: [] },
    };
  },
};
