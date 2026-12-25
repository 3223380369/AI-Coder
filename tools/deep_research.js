'use strict';

const fs = require('fs');
const os = require('os');
const path = require('path');
const research = require('../core/research');
const auxModel = require('../core/auxmodel');
const researchProfile = require('../core/research-profile');
const kb = require('../core/kb');
const store = require('../core/store');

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
  return String(s || '')
    .replace(/^\s*(最终答案|结论|答案)\s*[:：]\s*/i, '')
    // 模型有时把提示词里的“示例格式”当正文照抄，写出 [Ln]、[n] 这种空占位符。
    // 那不是真引用，留在正文里既难看，又会让引用校验判成“编号不存在”而整轮标失败。
    .replace(/[\[【]\s*(?:L\s*n|n|N)\s*[\]】]/g, '')
    .replace(/[ \t]{2,}/g, ' ')
    .trim();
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

function criticText(x) {
  if (x == null) return '';
  if (typeof x === 'string') return x.trim();
  if (typeof x === 'number' || typeof x === 'boolean') return String(x);
  if (typeof x === 'object') {
    const parts = ['claim', 'statement', 'explanation', 'detail', 'reason', 'evidence', 'sources', 'refs']
      .map(k => x[k]).filter(v => v != null && v !== '')
      .map(v => Array.isArray(v) ? v.join(',') : String(v));
    if (parts.length) return parts.join('：').slice(0, 600);
    try { return JSON.stringify(x).slice(0, 600); } catch (_) { return ''; }
  }
  return String(x);
}

function asList(v) {
  if (Array.isArray(v)) return v.map(criticText).filter(Boolean);
  const s = criticText(v);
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

function editDistance(a, b) {
  a = String(a || ''); b = String(b || '');
  const dp = Array.from({ length: a.length + 1 }, (_, i) => [i]);
  for (let j = 1; j <= b.length; j++) dp[0][j] = j;
  for (let i = 1; i <= a.length; i++) {
    for (let j = 1; j <= b.length; j++) {
      dp[i][j] = Math.min(dp[i - 1][j] + 1, dp[i][j - 1] + 1, dp[i - 1][j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1));
    }
  }
  return dp[a.length][b.length];
}

// 4B 规划模型偶尔把专有名词拼错（llama.cpp → llamma.cpp），会把整个检索带偏。
// 只对带 . _ - 的技术名做 1 字符纠错，并以用户原问题中的写法为准。
function fixLatinTypos(text, question) {
  const terms = String(question || '').match(/[A-Za-z][A-Za-z0-9]*(?:[.\-_][A-Za-z0-9]+)+/g) || [];
  if (!terms.length) return String(text || '');
  return String(text || '').replace(/[A-Za-z][A-Za-z0-9]*(?:[.\-_][A-Za-z0-9]+)+/g, tok => {
    for (const term of terms) {
      if (tok !== term && tok.length >= 5 && editDistance(tok.toLowerCase(), term.toLowerCase()) <= 1) return term;
    }
    return tok;
  });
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
    const q = fixLatinTypos(String(item.question || item.q || '').trim(), question);
    if (!q) continue;
    subs.push({
      question: q,
      search_query: fixLatinTypos(String(item.search_query || item.searchQuery || item.query || q).trim() || q, question),
      purpose: fixLatinTypos(String(item.purpose || item.why || '回答该子问题').trim(), question),
      expected_evidence: fixLatinTypos(String(item.expected_evidence || item.evidence || '至少一条可核对来源').trim(), question),
    });
  }
  if (!subs.length) {
    subs.push({ question, purpose: '直接回答总问题', expected_evidence: '至少一条可核对来源' });
  }
  return {
    goal: fixLatinTypos(String(obj.goal || question).trim(), question),
    scope: String(obj.scope || '').trim(),
    non_goals: asList(obj.non_goals || obj.nonGoals),
    subquestions: subs.slice(0, depth),
  };
}

// 本地知识库证据：默认只在本机推理时启用，避免把本地资料发给远程模型。
function isLocalBase(base) {
  const s = String(base || '');
  return /^(http:\/\/)?(127\.0\.0\.1|localhost|\[::1\])(?::|$)/i.test(s);
}

async function collectKbEvidence(question, subs, limit, base, vecFloor) {
  const hits = [];
  const seen = new Set();
  const queries = [question].concat((subs || []).map(s => s.question));
  for (const q of queries) {
    let list = [];
    // kb.search 是异步的：必须等结果，否则拿到的是 Promise，遍历时直接抛“list is not iterable”，整条研究链起不来。
    // base 以前传 null，等于只用关键词检索，语义召回全丢；现在传嵌入服务地址。
    try { list = (await kb.search(q, base || null, limit, undefined, vecFloor)) || []; } catch (_) { list = []; }
    if (!Array.isArray(list)) list = [];
    for (const h of list) {
      const key = String(h.doc && h.doc.id) + '#' + String(h.idx);
      if (seen.has(key)) continue;
      seen.add(key);
      hits.push({
        title: String((h.doc && h.doc.title) || '本地资料'),
        url: 'kb://' + String((h.doc && h.doc.id) || '') + '#' + String(h.idx || 0),
        snippet: String(h.text || '').slice(0, 400),
        text: String(h.text || ''),
        source: 'kb',
        score: Number(h.score) || 0,
        domain: 'kb',
        kbDoc: String((h.doc && h.doc.source) || ''),
      });
    }
  }
  return hits;
}

function localSourceBlock(localItems, maxCharsPerItem) {
  if (!localItems.length) return '';
  return localItems.map((it, i) => {
    const body = String(it.text || it.snippet || '').slice(0, maxCharsPerItem || 1200);
    return `[L${i + 1}] ${it.title}（本地知识库）\n来源：${it.kbDoc || '本地文件'}\n${body}`;
  }).join('\n\n');
}

function normalizeCritic(raw) {
  const obj = pickJson(raw);
  const out = { unsupported: [], contradictions: [], missing: [], raw: String(raw || '').slice(0, 400) };
  if (!obj || typeof obj !== 'object') {
    const text = String(raw || '').trim();
    if (text) out.unsupported = [text.slice(0, 500)];
    return out;
  }
  for (const k of ['unsupported', 'contradictions', 'missing']) {
    const v = obj[k] || obj[k === 'unsupported' ? 'unsupported_claims' : k];
    out[k] = asList(v);
  }
  return out;
}

function slugify(s) {
  return String(s || '').replace(/[^\u4e00-\u9fa5A-Za-z0-9]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 40) || 'research';
}

function writeReport(dir, payload, markdown) {
  const base = dir || path.join(ctxDataDir(), 'research');
  fs.mkdirSync(base, { recursive: true });
  const stamp = new Date().toISOString().replace(/[-:T]/g, '').slice(0, 14);
  const name = stamp + '-' + slugify(payload.question);
  const mdPath = path.join(base, name + '.md');
  const jsonPath = path.join(base, name + '.json');
  fs.writeFileSync(mdPath, markdown, 'utf8');
  fs.writeFileSync(jsonPath, JSON.stringify(payload, null, 2), 'utf8');
  return { mdPath, jsonPath, dir: base };
}

function ctxDataDir() {
  const d = store.dirs();
  if (d && d.data) return d.data;
  if (process.env.APPDATA) return path.join(process.env.APPDATA, 'AICoder');
  return path.join(os.tmpdir(), 'AICoder');
}

function reportMarkdown(r) {
  const lines = [];
  lines.push('# 研究报告：' + r.question, '');
  lines.push('- 生成时间：' + r.createdAt);
  lines.push('- 研究档位：' + r.profile.reason);
  lines.push('- 预算：深度 ' + r.profile.depth + ' · 每子问题来源 ' + r.profile.sources + ' · 并发 ' + r.profile.concurrency + ' · 缺口轮 ' + r.profile.gapRounds);
  lines.push('- 耗时：' + Math.round(r.elapsedMs / 1000) + ' 秒');
  lines.push('- 引用校验：' + (r.validation && r.validation.ok ? '通过' : '未通过'));
  lines.push('', '## 研究计划', '');
  lines.push('- 目标：' + r.plan.goal);
  lines.push('- 范围：' + (r.plan.scope || '未单独声明'));
  lines.push('- 非目标：' + (r.plan.non_goals.length ? r.plan.non_goals.join('；') : '无'));
  lines.push('');
  r.plan.subquestions.forEach((s, i) => {
    lines.push((i + 1) + '. ' + s.question + '（目的：' + s.purpose + '；需要：' + s.expected_evidence + '）');
  });
  lines.push('', '## 网页来源', '');
  lines.push('| 编号 | 标题 | 来源 | 分数 | URL |');
  lines.push('|---|---|---|---|---|');
  for (const s of r.sources) lines.push('| [' + s.n + '] | ' + String(s.title).replace(/\|/g, '\\|') + ' | ' + s.source + ' | ' + (Math.round(s.score * 10) / 10) + ' | ' + s.url + ' |');
  if (r.sources.some(s => s.sub)) {
    lines.push('', '## 来源关系', '');
    lines.push('| 编号 | 支撑的子问题 |');
    lines.push('|---|---|');
    r.sources.forEach(s => { if (s.sub) lines.push('| [' + s.n + '] | ' + String(s.sub).replace(/\|/g, '\\|') + ' |'); });
  }
  if (r.localSources.length) {
    lines.push('', '## 本地知识库证据', '');
    lines.push('| 编号 | 标题 | 文件 | 分数 |');
    lines.push('|---|---|---|---|');
    r.localSources.forEach((s, i) => lines.push('| [L' + (i + 1) + '] | ' + String(s.title).replace(/\|/g, '\\|') + ' | ' + String(s.kbDoc || '').replace(/\|/g, '\\|') + ' | ' + (Math.round(s.score * 10) / 10) + ' |'));
  }
  lines.push('', '## 结论', '', r.answer, '');
  lines.push('## 引用校验', '');
  lines.push('- 结果：' + (r.validation.ok ? '通过' : '未通过'));
  if (r.validation.issues && r.validation.issues.length) lines.push('- 问题：' + r.validation.issues.join('；'));
  lines.push('- 引用：' + ((r.validation.cited || []).map(n => '[' + n + ']').concat((r.validation.localCited || []).map(n => '[L' + n + ']')).join(' ') || '无'));
  if (r.critic && r.critic.length) {
    lines.push('', '## 批判性复核', '');
    r.critic.forEach((c, i) => {
      lines.push('### 第 ' + (i + 1) + ' 轮', '');
      lines.push('- 无证据断言：' + (c.unsupported.length ? c.unsupported.join('；') : '无'));
      lines.push('- 证据矛盾：' + (c.contradictions.length ? c.contradictions.join('；') : '无'));
      lines.push('- 缺失视角：' + (c.missing.length ? c.missing.join('；') : '无'), '');
    });
  }
  lines.push('## 子智能体轨迹', '', '```', r.trace.join('\n'), '```', '');
  return lines.join('\n');
}

module.exports = {
  _fixLatinTypos: fixLatinTypos,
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
      critic_rounds: { type: 'integer', minimum: 0, description: '汇总后跑几轮批判性复核（只找无证据断言/矛盾/缺失视角），默认取设置值，0 关闭' },
      kb_results: { type: 'integer', minimum: 0, description: '本地知识库证据条数；0 或省略按子问题数动态推导，不设上限' },
    },
    required: ['question'],
  },
  async run(args, ctx) {
    const startedAt = Date.now();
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

    // 本地知识库先检索：和网页 reader 同时进行，不额外增加等待；命中作为 [L1].. 本地证据。
    const kbAllowed = isLocalBase(ctx.base) || settings.researchKbToRemote === true;
    const kbLimitRaw = args.kb_results != null ? Number(args.kb_results) : Number(settings.researchKbResults);
    const kbLimit = Number.isFinite(kbLimitRaw) && kbLimitRaw > 0 ? kbLimitRaw : Math.max(3, plan.subquestions.length * 3);
    const kbItems = kbAllowed ? await collectKbEvidence(question, plan.subquestions, kbLimit, await (async () => {
      try { return typeof ctx.getEmbedBase === 'function' ? String((await ctx.getEmbedBase()) || '') : ''; } catch (_) { return ''; }
    })(), Number(settings.kbVecMinScore)) : [];
    if (kbAllowed) trace.push('本地知识库：' + (kbItems.length ? kbItems.length + ' 条命中（[L1]..）' : '无命中'));
    else trace.push('本地知识库：当前为远程模型，默认不发送本地资料，已跳过');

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
          academic: wantsAcademic(s.question, s.search_query),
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
            academic: wantsAcademic(g.question, g.search_query),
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
    if (!evidence.length && !kbItems.length) return { ok: false, output: '缺口补搜后仍没有可用证据：\n' + trace.join('\n') };

    const allItems = [];
    const seen = new Set();
    for (const e of evidence) {
      for (const it of e.items) {
        const key = String(it.url || '') || (String(it.title || '') + '|' + String(it.snippet || '').slice(0, 80));
        if (seen.has(key)) continue;
        seen.add(key);
        allItems.push(Object.assign({}, it, { sub: String((e.sub && e.sub.question) || '') }));
      }
    }
    const sourceText = research.sourceBlock(allItems, {
      maxCharsPerItem: profile.snippetChars,
      maxBytes: Math.max(5000, Math.round(Number(settings.ctx || 16384) * 0.85)),
    });
    const localText = localSourceBlock(kbItems, profile.snippetChars);
    const evidenceText = (sourceText || '（没有网页来源）') + (localText ? '\n\n本地知识库证据（编号从 [L1] 开始）：\n' + localText : '');
    trace.push('证据汇总：' + allItems.length + ' 条去重网页来源' + (kbItems.length ? ' + ' + kbItems.length + ' 条本地证据' : ''));

    // 3) 汇总：只允许基于编号证据回答，并把研究目的写进任务约束
    // 当天日期必须显式写进提示词：模型没有可靠的时间感，不告诉它今天几号，
    // 它会把证据里的旧事按“当前”来叙述。
    const todayStr = (() => {
      const d = new Date();
      const p = v => (v < 10 ? '0' + v : String(v));
      return d.getFullYear() + '-' + p(d.getMonth() + 1) + '-' + p(d.getDate());
    })();
    let answer = '';
    try {
      answer = await ctx.complete(ctx.base, [
        { role: 'system', content: '你是主研究智能体。只能依据给出的编号证据回答；网页证据用半角方括号包数字标注，本地知识库证据用字母L加数字标注（例如本地第一条就是方括号L1）。证据不足就明确说不足，不要编造；证据冲突要说明分歧。按研究目标组织答案，不展开明确不做的范围。用简体中文，先结论后要点。\n写作要求：\n1. 先给一句话结论，再分点展开，每条要点句尾必须带编号引用。\n2. 证据弱但方向明确的，写“现有证据显示……（证据强度有限，见对应编号）”，不要整篇只写“无法确定”。\n3. 确实没有证据覆盖的子问题，单独列一行“缺口：<子问题>（缺 <还需要什么证据>）”，让用户知道下一步补什么。\n4. 不要复述证据原文，要按目标做归纳和取舍。\n5. 不要输出英文占位符（例如把“编号”写成 n 或 Ln），每个编号都必须换成真实数字。\n6. 时效铁律：编号证据里每条都标了发布时间，也可能标“未知”。凡是引用带日期的证据，必须在句子里写明它的年份或日期（例如“2023 年 3 月的报道”），绝对不许用“今年”“近日”“最近”去指代往年资料。\n7. 如果证据整体偏旧、而研究目标要的是最新情况，必须在开头说明“能查到的最新资料截至某年某月某日，之后的情况没有证据”，不许拿旧资料冒充现状。\n8. 标注“发布时间未知”的证据只能当背景，不能当最新进展引用。' },
        {
          role: 'user',
          content: '当前日期：' + todayStr +
            '\n研究目标：' + plan.goal +
            '\n研究范围：' + (plan.scope || '按总问题') +
            '\n明确不做：' + (plan.non_goals.length ? plan.non_goals.join('；') : '无') +
            '\n\n子问题与提炼目的：\n' + plan.subquestions.map((s, i) => (i + 1) + '. ' + s.question + '（目的：' + s.purpose + '；需要：' + s.expected_evidence + '）').join('\n') +
            '\n\n编号证据：\n' + evidenceText +
            '\n\n请给最终答案。',
        },
      ], settings, ctx.signal);
    } catch (e) {
      return { ok: false, output: '汇总失败：' + e.message + '\n' + trace.join('\n') };
    }
    answer = cleanAnswer(answer);
    if (!answer) return { ok: false, output: '汇总没有产生正文\n' + trace.join('\n') };

    // 4) 引用校验：不把“看起来像有来源”当作已经核对
    let validation = research.validateAnswer(answer, allItems, null, kbItems);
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
            content: '你是引用修复子智能体。唯一任务是修正引用标注，不改变事实：为每个有证据支持的事实句尾加网页编号（方括号包真实数字，本地证据用字母L加真实数字，例如方括号L1），没有证据支持的句子必须删除或改写为“证据不足”；不要新增证据里没有的结论，不要解释，只输出修复后的完整答案。不要保留字母 n 或 Ln 这类占位符。',
          },
          {
            role: 'user',
            content: '校验问题：' + validation.issues.join('；') +
              '\n\n待修复答案：\n' + answer +
              '\n\n可用编号证据：\n' + evidenceText +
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
      validation = research.validateAnswer(answer, allItems, null, kbItems);
      repairs.push({ attempt, ok: validation.ok });
      trace.push('引用修复第 ' + attempt + ' 轮：' + (validation.ok ? '通过' : '未通过（' + validation.issues.join('；') + '）'));
      if (validation.ok) break;
    }
    // 4c) 链接真实性：本轮没抓过的站点链接不当作出处，摘掉并补上真实来源。
    const linkClean = research.sanitizeLinks(answer, allItems, kbItems);
    if (linkClean.removed.length) {
      answer = linkClean.text;
      validation.fabricated = (validation.fabricated || []).concat(linkClean.removed);
      validation.issues = (validation.issues || []).concat(['已移除 ' + linkClean.removed.length + ' 条本轮没抓到的链接：' + linkClean.removed.slice(0, 5).join('、')]);
      trace.push('链接核验：移除未抓取链接 ' + linkClean.removed.length + ' 条');
    }

    const validationLine = validation.ok
      ? '引用校验：通过（' + ((validation.cited.length || validation.localCited.length)
        ? '引用编号 ' + validation.cited.map(n => '[' + n + ']').concat(validation.localCited.map(n => '[L' + n + ']')).join(' ')
        : '无引用需求') + '）' + (validation.issues.length ? ' · 附注：' + validation.issues.join('；') : '')
      : '引用校验：未通过 → ' + validation.issues.join('；');

    // 4b) 批判性复核：只找无证据断言、矛盾、缺失视角，不重写答案；轮数可配，0 关闭。
    const criticRawLimit = args.critic_rounds != null ? Number(args.critic_rounds) : Number(settings.researchCriticRounds);
    const criticLimit = Number.isFinite(criticRawLimit) ? Math.max(0, criticRawLimit) : 1;
    const critic = [];
    for (let round = 1; round <= criticLimit; round++) {
      try {
        const raw = await ctx.complete(ctx.base, [
          {
            role: 'system',
            content: '你是研究批判子智能体。只输出 JSON 对象：{"unsupported":["没有证据编号支持的断言"],"contradictions":["互相矛盾的证据或说法"],"missing":["缺失的重要视角或反例"]}。逐条对照答案与证据，没有就输出空数组；不要重写答案，不要解释，不要 Markdown。',
          },
          {
            role: 'user',
            content: '研究问题：' + question +
              '\n\n待复核答案：\n' + answer +
              '\n\n可用证据：\n' + evidenceText +
              (critic.length ? '\n\n上一轮复核结论：\n' + JSON.stringify(critic[critic.length - 1]) : ''),
          },
        ], Object.assign({}, fast, { maxTokens: Math.max(500, Math.round(Number(settings.maxTokens) || 700)) }), ctx.signal);
        const c = normalizeCritic(raw);
        critic.push(c);
        trace.push('critic[' + round + '] 无证据断言 ' + c.unsupported.length + ' · 矛盾 ' + c.contradictions.length + ' · 缺失视角 ' + c.missing.length);
      } catch (e) {
        trace.push('critic[' + round + '] 失败：' + e.message);
        break;
      }
    }
    const criticText = critic.length
      ? '\n\n批判性复核（' + critic.length + ' 轮）：\n' + critic.map((c, i) => [
        '第 ' + (i + 1) + ' 轮',
        '  无证据断言：' + (c.unsupported.length ? c.unsupported.join('；') : '无'),
        '  证据矛盾：' + (c.contradictions.length ? c.contradictions.join('；') : '无'),
        '  缺失视角：' + (c.missing.length ? c.missing.join('；') : '无'),
      ].join('\n')).join('\n')
      : '';

    // 返回可点击的来源清单，和正文里的 [n] 一一对应；不能只返回一段文字，否则 UI 无法展示引用。
    const sources = allItems.map((it, i) => ({
      n: i + 1,
      title: String(it.title || it.url || '来源'),
      url: String(it.url || ''),
      source: String(it.source || ''),
      snippet: String(it.snippet || '').slice(0, 400),
      score: Number(it.score) || 0,
      domain: String(it.domain || ''),
      sub: String(it.sub || ''),
      createdAt: String(it.createdAt || ''),
    }));
    const localSources = kbItems.map((it, i) => ({
      n: 'L' + (i + 1),
      title: String(it.title || '本地资料'),
      url: String(it.url || ''),
      source: 'kb',
      snippet: String(it.snippet || '').slice(0, 400),
      score: Number(it.score) || 0,
      kbDoc: String(it.kbDoc || ''),
    }));

    // 5) 研究落盘：Markdown + JSON，含计划、来源、本地证据、校验、批判复核、轨迹和耗时。
    const payload = {
      question, createdAt: new Date().toISOString(), elapsedMs: Date.now() - startedAt,
      profile: { reason: profile.reason, depth: profile.depth, sources: profile.sources, concurrency: profile.concurrency, gapRounds: profile.gapRounds, gapQueries: profile.gapQueries, budget: profile.budget },
      plan, sources, localSources, answer, validation, critic, trace,
      repairs,
    };
    let report = null;
    try {
      const md = reportMarkdown(payload);
      report = writeReport((ctx && ctx.reportDir) || '', payload, md);
      trace.push('研究报告：' + report.mdPath);
    } catch (e) {
      trace.push('研究报告写入失败：' + e.message);
    }

    return {
      ok: validation.ok,
      output: answer + criticText + '\n\n---\n' + validationLine + '\n\n子智能体链路：\n' + trace.join('\n')
        + (repairs.length ? '\n引用修复：' + repairs.map(x => '第 ' + x.attempt + ' 轮 ' + (x.ok ? '通过' : '未通过')).join('；') : ''),
      validation, critic, sources, localSources,
      report: report ? { md: report.mdPath, json: report.jsonPath, dir: report.dir } : null,
      ledger: { query: question, sources: [], items: sources, issues: [] },
    };
  },
};
