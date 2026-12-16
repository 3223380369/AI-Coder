'use strict';

// 研究预算解析器：默认按机器能力动态推导，高配优先；用户可以用 preset 或具体字段覆盖。
// 这里只做“推荐值”，不是上限。任何大于 0 的用户值都原样使用，不因本机配置被截断。
const os = require('os');
const models = require('./models');

const PRESETS = {
  fast: {
    tier: 'fast', depth: 3, sources: 6, gapRounds: 0, gapQueries: 3,
    concurrency: 6, pages: 1, maxPages: 3, budgetFactor: 2,
    pageChars: 6000, snippetChars: 900,
  },
  deep: {
    tier: 'deep', depth: 8, sources: 18, gapRounds: 2, gapQueries: 4,
    concurrency: 12, pages: 2, maxPages: 8, budgetFactor: 4,
    pageChars: 9000, snippetChars: 1400,
  },
  ultra: {
    tier: 'ultra', depth: 16, sources: 48, gapRounds: 5, gapQueries: 8,
    concurrency: 32, pages: 3, maxPages: 16, budgetFactor: 8,
    pageChars: 14000, snippetChars: 2200,
  },
  standard: {
    tier: 'standard', depth: 5, sources: 10, gapRounds: 1, gapQueries: 3,
    concurrency: 6, pages: 2, maxPages: 6, budgetFactor: 3,
    pageChars: 7000, snippetChars: 1200,
  },
};

function num(v) {
  const n = Number(v);
  return Number.isFinite(n) ? n : 0;
}

function hardware(settings) {
  const s = settings || {};
  const cores = Math.max(1, os.cpus().length || 1);
  const ramGb = Math.max(1, Math.round(os.totalmem() / (1024 ** 3) * 10) / 10);
  const vramGb = Math.max(0, num(s.gpuVramGb || process.env.AICODER_GPU_VRAM_GB));
  const remote = String(s.provider || '') === 'remote' && !!(s.remoteBase || s.remoteModel || s.remoteKey);
  let tier = 'standard';
  if (remote || vramGb >= 24 || ramGb >= 64) tier = 'ultra';
  else if (vramGb >= 12 || ramGb >= 32 || cores >= 12) tier = 'deep';
  else if (ramGb < 8 || cores < 4) tier = 'fast';
  return { cores, ramGb, vramGb, remote, tier };
}

function selectedPreset(settings, args) {
  const requested = String((args && args.preset) || (settings && settings.researchPreset) || 'auto').toLowerCase();
  if (PRESETS[requested]) return requested;
  return hardware(settings).tier;
}

function positiveOverride(settings, key) {
  const v = num(settings && settings[key]);
  return v > 0 ? v : null;
}

function gapRoundsOverride(settings) {
  if (!settings || settings.deepResearchGapRounds == null) return null;
  const v = num(settings.deepResearchGapRounds);
  if (v === 0) return 0;
  return v > 0 ? v : null;
}

function resolve(settings, args) {
  const s = settings || {};
  const hw = hardware(s);
  const presetName = selectedPreset(s, args);
  const base = PRESETS[presetName] || PRESETS[hw.tier] || PRESETS.standard;
  const ctx = Math.max(2048, num(s.ctx) > 0 ? num(s.ctx) : models.effectiveCtx(s, 16384));
  const argDepth = num(args && args.depth);
  const argSources = num(args && args.max_sources);
  const argConcurrency = num(args && args.concurrency);
  const argGapQueries = num(args && args.gap_queries);
  const argGap = args && args.gap_rounds != null ? num(args.gap_rounds) : null;
  const depth = argDepth > 0 ? argDepth : (positiveOverride(s, 'deepResearchDepth') || base.depth);
  const sources = argSources > 0 ? argSources : (positiveOverride(s, 'deepResearchSources') || base.sources);
  const concurrency = argConcurrency > 0 ? argConcurrency : (positiveOverride(s, 'deepResearchConcurrency') || base.concurrency);
  const gapQueries = argGapQueries > 0 ? argGapQueries : (positiveOverride(s, 'deepResearchGapQueries') || base.gapQueries);
  const gapSetting = gapRoundsOverride(s);
  const gapRounds = gapSetting != null
    ? gapSetting
    : (argGap != null ? argGap : base.gapRounds);
  const pages = Math.max(1, num(s.searchPages) || base.pages);
  const maxPages = Math.max(1, num(s.searchMaxPages) || base.maxPages);
  const budget = Math.max(24000, num(s.deepResearchBudget) || Math.round(ctx * base.budgetFactor));
  return {
    preset: presetName,
    tier: hw.tier,
    hardware: hw,
    depth: Math.max(1, Math.round(depth)),
    sources: Math.max(1, Math.round(sources)),
    concurrency: Math.max(1, Math.round(concurrency)),
    gapRounds: Math.max(0, Math.round(gapRounds)),
    gapQueries: Math.max(1, Math.round(gapQueries)),
    pages,
    maxPages,
    budget,
    pageChars: positiveOverride(s, 'researchPageChars') || base.pageChars,
    snippetChars: positiveOverride(s, 'researchSnippetChars') || base.snippetChars,
    reason: `${presetName} / 检测档 ${hw.tier} · ${hw.cores} 核 · ${hw.ramGb}GB RAM · ${hw.vramGb ? hw.vramGb + 'GB VRAM' : '无 GPU 信息'}${hw.remote ? ' · 远程模型' : ''}`,
  };
}

module.exports = { resolve, hardware, PRESETS };
