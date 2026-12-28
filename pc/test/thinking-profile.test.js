'use strict';

const assert = require('assert');
const { DEFAULTS } = require('../core/settings-schema');
const thinking = require('../core/thinking');

// 设置项必须是用户可调的，不能把思考预算写死在服务启动参数里。
for (const key of ['thinkingMode', 'thinkingBudgetPreset', 'reasoningBudget', 'reasoningEffort', 'reasoningFormat', 'reasoningPreserve']) {
  assert.ok(Object.prototype.hasOwnProperty.call(DEFAULTS, key), '缺少思考设置项 ' + key);
}

// 从 GGUF 模板特征识别，而不是只看文件名。
const mimo = thinking.classify({
  name: 'MiMo-V2.6-Distill-Qwen-9B-Q5_K_M.gguf', arch: 'qwen35',
  template: '{% set enable_thinking = enable_thinking | default(true) %}<think></think>',
});
assert.strictEqual(mimo.kind, 'hybrid');
assert.strictEqual(mimo.defaultThinking, true);
assert.strictEqual(mimo.supportsEnableThinking, true);
assert.strictEqual(mimo.needsNoThinkTemplate, true, 'MiMo 关闭思考必须换预闭合模板，否则原生模板会直接 EOS');

const qwen35 = thinking.classify({
  name: 'Qwen3.5-4B.Q8_0.gguf', arch: 'qwen35',
  template: 'assistant<think></think>{{ reasoning_content }}',
});
assert.strictEqual(qwen35.kind, 'hybrid');
assert.strictEqual(qwen35.needsNoThinkTemplate, true, '没有 enable_thinking 的 3.5 模板应走预闭合模板');

const spark = thinking.classify({
  name: 'Spark-X2.6-4B-Q8_0.gguf', arch: 'spark2_5',
  template: '{% set enable_thinking = enable_thinking | default(true) %}{%- if enable_thinking is true %}reasoning_effort<think></think>',
});
assert.strictEqual(spark.kind, 'hybrid');
assert.strictEqual(spark.supportsEffort, true);
assert.ok(spark.effortLevels.includes('high'));

const qwen3 = thinking.classify({
  name: 'Qwen3-4B.gguf', arch: 'qwen3',
  template: 'enable_thinking<think></think>/think',
});
assert.strictEqual(qwen3.defaultThinking, false, 'Qwen3 默认不思考');

const omni = thinking.classify({ name: 'Qwen2.5-Omni-3B-Q4_K_M.gguf', arch: 'qwen2vl', template: '<|im_start|>' });
assert.strictEqual(omni.kind, 'none');

const base = Object.assign({}, DEFAULTS, {
  chatModel: 'MiMo-V2.6-Distill-Qwen-9B-Q5_K_M.gguf',
  thinkingMode: 'off', thinkingBudgetPreset: 'off', reasoningBudget: 0,
});
const off = thinking.resolve(base, mimo, { params: 9.4e9, ctx: 16384, backend: { available: false } });
assert.strictEqual(off.enabled, false);
assert.strictEqual(off.budget, 0);
assert.strictEqual(off.reasoningMode, 'off');
assert.strictEqual(off.useNoThinkTemplate, true, '关闭思考时应启用预闭合模板');
assert.deepStrictEqual(off.requestKwargs, { enable_thinking: false });

const auto = thinking.resolve(Object.assign({}, base, { thinkingMode: 'auto', thinkingBudgetPreset: 'auto' }), mimo, { params: 9.4e9, ctx: 16384, backend: { available: false } });
assert.strictEqual(auto.enabled, true);
assert.ok(auto.budget > 0 && auto.budget <= 1024, 'CPU 9B 推荐预算应保守但可调');
assert.strictEqual(auto.requestKwargs, null, 'auto 不应强制覆盖模板默认');

const max = thinking.resolve(Object.assign({}, base, { thinkingMode: 'on', thinkingBudgetPreset: 'max' }), mimo, { params: 9.4e9 });
assert.strictEqual(max.budget, -1, 'max 必须真的不限');

const limited = thinking.resolve(Object.assign({}, base, { thinkingMode: 'on', thinkingBudgetPreset: 'medium', maxTokens: 96 }), spark, { params: 4.3e9 });
assert.ok(limited.budget <= 68, '思考预算必须给最终正文留出空间');
assert.ok(limited.budget >= 1, '保留思考时预算不能被压成 0');

const tiny = thinking.resolve(Object.assign({}, base, { thinkingMode: 'on', thinkingBudgetPreset: 'medium', maxTokens: 24 }), spark, { params: 4.3e9 });
assert.strictEqual(tiny.enabled, false, '极小输出上限应直接关闭思考，先保证有正文');
assert.strictEqual(tiny.budget, 0);

const always = thinking.resolve(Object.assign({}, base, { thinkingMode: 'off', thinkingBudgetPreset: 'low' }), Object.assign({}, mimo, { kind: 'always', canDisable: false }), { params: 9.4e9 });
assert.strictEqual(always.enabled, true, '始终思考模型不能被 UI 强行关闭');
assert.ok(always.warning);

console.log('thinking-profile tests passed');
