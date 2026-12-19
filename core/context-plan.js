'use strict';

// 上下文规划：按模型真实训练窗口、KV 缓存和当前空闲内存逐级增长。
// 这里不写死“某模型只能 16K”；只给出当前机器能承受的下一档，加载失败由调用方回退。

const GB = 1024 ** 3;
const KIB = 1024;

function positive(n, fallback) {
  const v = Number(n);
  return Number.isFinite(v) && v > 0 ? v : fallback;
}

function roundDown1024(n) {
  return Math.max(1024, Math.floor(n / 1024) * 1024);
}

function roundUp1024(n) {
  return Math.max(1024, Math.ceil(n / 1024) * 1024);
}

// 从当前窗口向上取下一档：至少 +4K 或 1.5 倍，按 1K 对齐。
// 不用固定档位表，模型原生 128K 时也不会被 32K 表卡住。
function nextCtxStep(from, ceiling, minCtx) {
  const current = positive(from, 2048);
  const cap = positive(ceiling, Number.MAX_SAFE_INTEGER);
  if (current >= cap) return current;
  let next = roundUp1024(Math.max(current + 4096, current * 1.5));
  if (next > cap) next = roundDown1024(cap);
  const floor = positive(minCtx, 0);
  while (floor && next < floor && next < cap) {
    const step = roundUp1024(Math.max(next + 4096, next * 1.5));
    if (step <= next) break;
    next = Math.min(cap, step);
  }
  if (next <= current) return current;
  return next;
}

function kvBytesPerToken(profile) {
  return positive(profile && profile.kvPerToken, 0);
}

// 可用 KV 预算：空闲内存保留 5% 给系统波动，再扣掉权重和运行时开销。
// 不用 0.7/1.08 那种过于保守的系数，否则 4B 在 8GB 空闲时会被错误卡在 16K。
function memoryCtxCeiling(profile, freeGB) {
  const kv = kvBytesPerToken(profile);
  if (!kv) return 0;
  const free = positive(freeGB, profile && profile.freeGB) * GB;
  const weights = positive(profile && profile.sizeGB, 0) * GB * 1.03;
  const usable = Math.max(0, free * 0.95 - weights);
  if (usable <= 0) return 0;
  return roundDown1024(usable / kv);
}

// 扩窗会先停旧服务再起新服务：旧权重和旧 KV 会释放，权重重新加载后净占用不变，
// 真正新增的只有 (新窗口 - 当前窗口) 的 KV。因此可用额度是「当前空闲 + 当前 KV」，
// 不能把权重再从空闲内存里扣一遍，否则小内存机器永远算不出可扩窗口。
function memoryGrowCeiling(profile, currentCtx, freeGB) {
  const kv = kvBytesPerToken(profile);
  if (!kv) return 0;
  const free = positive(freeGB, profile && profile.freeGB) * GB;
  const currentKv = positive(currentCtx, 0) * kv;
  return roundDown1024((free + currentKv) / kv);
}

function ceilings(profile, opts) {
  const o = opts || {};
  const trained = positive(profile && profile.nativeCtx, 0);
  const byMemory = memoryCtxCeiling(profile, o.freeGB);
  const requestedCap = positive(o.maxCtx, 0);
  let ceiling = Number.MAX_SAFE_INTEGER;
  if (trained) ceiling = Math.min(ceiling, trained);
  if (byMemory) ceiling = Math.min(ceiling, byMemory);
  if (requestedCap) ceiling = Math.min(ceiling, requestedCap);
  if (ceiling === Number.MAX_SAFE_INTEGER) ceiling = 0;
  return { trained, byMemory, requestedCap, ceiling };
}

/**
 * 新会话/新加载时该用多大窗口。
 * settings.ctx > 0 是用户明确指定，尊重但不超过模型训练上限；
 * settings.ctx = 0 表示自动：取模型原生窗口与内存预算的较小值。
 */
function planInitial(profile, settings, opts) {
  const s = settings || {};
  const o = opts || {};
  const c = ceilings(profile, { freeGB: o.freeGB, maxCtx: o.maxCtx });
  const asked = Number(s.ctx);
  const recommended = positive(profile && profile.recommendedCtx, 16384);
  if (Number.isFinite(asked) && asked > 0) {
    const wanted = Math.max(2048, Math.floor(asked));
    const ctx = c.trained ? Math.min(wanted, c.trained) : wanted;
    return {
      ctx, mode: 'manual', from: wanted, to: ctx, trained: c.trained,
      memoryMax: c.byMemory, ceiling: c.ceiling,
      capped: ctx !== wanted, reason: ctx !== wanted ? 'model_max' : '',
    };
  }
  let ctx = recommended;
  if (c.trained) ctx = Math.min(ctx, c.trained);
  if (c.byMemory) ctx = Math.min(ctx, c.byMemory);
  ctx = roundDown1024(Math.max(2048, ctx));
  return {
    ctx, mode: 'auto', from: recommended, to: ctx, trained: c.trained,
    memoryMax: c.byMemory, ceiling: c.ceiling,
    capped: ctx !== recommended, reason: ctx !== recommended ? 'fit' : '',
  };
}

/**
 * 当前窗口不够时，算下一档。返回 ok:false 时调用方应保留原窗口并回退到压缩历史。
 */
function planGrow(profile, currentCtx, opts) {
  const o = opts || {};
  const c = ceilings(profile, { freeGB: o.freeGB, maxCtx: o.maxCtx });
  const from = Math.max(1024, Math.floor(positive(currentCtx, 0)));
  // 已加载模型扩窗按“重启后净增量”估算；未加载过才按完整权重大小估算。
  const growMax = memoryGrowCeiling(profile, from, o.freeGB);
  let ceiling = c.ceiling;
  if (growMax > 0) ceiling = ceiling ? Math.min(ceiling, growMax) : growMax;
  const memoryBound = (growMax > 0 && growMax <= from) || (c.byMemory && from >= c.byMemory);
  if (!ceiling || ceiling <= from) {
    return {
      ok: false, from, to: from, trained: c.trained, memoryMax: c.byMemory,
      reason: c.trained && from >= c.trained ? 'model_max' : (memoryBound ? 'memory' : 'at_max'),
    };
  }
  const to = nextCtxStep(from, ceiling, o.minCtx);
  if (to <= from) {
    return {
      ok: false, from, to: from, trained: c.trained, memoryMax: c.byMemory,
      reason: c.trained && from >= c.trained ? 'model_max' : 'at_max',
    };
  }
  return { ok: true, from, to, trained: c.trained, memoryMax: c.byMemory, ceiling };
}

function messageCost(m) {
  const c = Array.isArray(m && m.content) ? JSON.stringify(m.content) : String((m && m.content) || '');
  return estimateTokens(c) + 8;
}

// 粗略 token 估算：中文按字计、英文按字符/3.6 计。
// 统一按字节/3 会把中文高估约 1.6 倍，导致“明明 24K 装得下却先扩到 32K”或直接截断长材料。
function estimateTokens(text) {
  const s = String(text || '');
  if (!s) return 0;
  let cjk = 0;
  let ascii = 0;
  let other = 0;
  for (const ch of s) {
    const code = ch.codePointAt(0);
    if ((code >= 0x2e80 && code <= 0x9fff) || (code >= 0xf900 && code <= 0xfaff)
      || (code >= 0x3040 && code <= 0x30ff) || (code >= 0xac00 && code <= 0xd7af)) cjk++;
    else if (code < 0x80) ascii++;
    else other++;
  }
  return Math.ceil(cjk * 0.62 + ascii / 3.6 + other * 0.75);
}

function promptTokens(messages) {
  return (messages || []).reduce((n, m) => n + messageCost(m), 0);
}

/**
 * 消息是否已经接近窗口上限；用于在请求前决定是否先扩窗，而不是等 400。
 */
function needsGrowth(messages, currentCtx, opts) {
  const o = opts || {};
  const reserve = Math.max(0, Number(o.reserve) || 0);
  const fill = Math.min(1, Math.max(0.05, Number(o.fill) || 0.9));
  const used = promptTokens(messages);
  const budget = Math.max(512, Math.floor((positive(currentCtx, 0) - reserve) * fill));
  return { used, budget, needed: used > budget };
}

module.exports = { nextCtxStep, memoryCtxCeiling, memoryGrowCeiling, ceilings, planInitial, planGrow, promptTokens, needsGrowth, messageCost, estimateTokens };

