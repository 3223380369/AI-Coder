'use strict';
const assert = require('assert');
const plan = require('../core/context-plan');

const profile = {
  sizeGB: 5.29,
  nativeCtx: 131072,
  recommendedCtx: 24576,
  kvPerToken: 160 * 1024,
};

(async () => {
  // 自动模式：取模型推荐窗口，不被固定 16K 卡住。
  const auto = plan.planInitial(profile, { ctx: 0 }, { freeGB: 32 });
  assert.strictEqual(auto.ctx, 24576, '自动模式应使用模型推荐窗口');
  assert.strictEqual(auto.mode, 'auto');

  // 用户明确指定 16K：尊重用户，不擅自改成 32K。
  const manual = plan.planInitial(profile, { ctx: 16384 }, { freeGB: 32 });
  assert.strictEqual(manual.ctx, 16384, '用户显式 16K 应保留');
  assert.strictEqual(manual.mode, 'manual');

  // 用户指定超过模型训练窗口：只截到训练上限。
  const capped = plan.planInitial(profile, { ctx: 262144 }, { freeGB: 64 });
  assert.strictEqual(capped.ctx, 131072, '不得超过模型训练窗口');
  assert.strictEqual(capped.capped, true);

  // 内存不足时自动模式应被内存上限压住，而不是硬塞。
  const lowMem = plan.planInitial(profile, { ctx: 0 }, { freeGB: 8 });
  assert.ok(lowMem.ctx < 24576, '8GB 空闲内存应压低窗口');
  assert.strictEqual(lowMem.reason, 'fit');

  // 扩窗：16K -> 24K，不跳档；24K -> 36K（1.5 倍向上取整）。
  const grow1 = plan.planGrow(profile, 16384, { freeGB: 64, minCtx: 16384 });
  assert.strictEqual(grow1.ok, true);
  assert.strictEqual(grow1.to, 24576, '下一档应为 24K');
  const grow2 = plan.planGrow(profile, 24576, { freeGB: 64, minCtx: 16384 });
  assert.strictEqual(grow2.to, 36864, '下一档应为 36K');

  // 已加载模型扩窗只新增 KV：16K 已占 2GB KV，即使系统只剩 1GB 空闲，也能扩到 24K。
  const growTight = plan.planGrow(profile, 16384, { freeGB: 1, minCtx: 16384 });
  assert.strictEqual(growTight.ok, true, '小内存机器不能因为重复扣权重而永远不扩窗');
  assert.ok(growTight.to > 16384 && growTight.to <= 24576, '16K 应至少向上扩一档，并按真实内存封顶');

  // 已到训练上限：不再扩，交给压缩历史。
  const top = plan.planGrow(profile, 131072, { freeGB: 64 });
  assert.strictEqual(top.ok, false);
  assert.strictEqual(top.reason, 'model_max');

  // 当前窗口很小、空闲内存也极低：连当前 KV 都难保住时不能扩。
  const memTop = plan.planGrow(Object.assign({}, profile, { nativeCtx: 0 }), 2048, { freeGB: 0.01 });
  assert.strictEqual(memTop.ok, false);
  assert.strictEqual(memTop.reason, 'memory');

  // 消息预算：接近窗口时应提示先扩窗。
  const messages = [
    { role: 'system', content: 'x'.repeat(30000) },
    { role: 'user', content: 'y'.repeat(30000) },
  ];
  const need = plan.needsGrowth(messages, 16384, { reserve: 512, fill: 0.9 });
  assert.strictEqual(need.needed, true, '大提示应判定需要扩窗');
  assert.ok(need.used > need.budget);

  const small = plan.needsGrowth([{ role: 'user', content: '你好' }], 16384, { reserve: 512, fill: 0.9 });
  assert.strictEqual(small.needed, false, '短提示不应扩窗');

  // 中文 Token 估算不能按字节/3 高估：32K 汉字应落在 1.5 万到 2.2 万之间，24K 窗口应能直接装下。
  const cjk = '中'.repeat(32000);
  const est = plan.estimateTokens(cjk);
  assert.ok(est > 15000 && est < 22000, '中文 Token 估算应在合理区间，实际 ' + est);
  assert.strictEqual(
    plan.needsGrowth([{ role: 'user', content: cjk }], 24576, { reserve: 1500, fill: 0.9 }).needed,
    false,
    '32K 汉字在 24K 窗口下不应再判为必须扩窗'
  );

  console.log('context plan checks passed:', auto.ctx, grow1.to, grow2.to, Math.round(need.used), est);
})().catch(e => {
  console.error(e && e.stack || e);
  process.exit(1);
});
