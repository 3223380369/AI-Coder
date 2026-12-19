'use strict';

// 思考能力不是“一个布尔开关”。不同模型的模板分别支持：
// 1) 模板参数 enable_thinking（Qwen3/3.5、MiMo、Spark、LFM 等）
// 2) 软提示 /think、/no_think（Qwen3 一类）
// 3) 推理强度 reasoning_effort（DeepSeek V4、Spark、GPT-OSS 等）
// 4) 采样器级 token 预算 reasoning-budget（llama.cpp 对已开启的思考块强制收尾）
// 本模块只负责识别和推荐，不把任何模型的预算写死；用户选择始终优先。

const BUDGET_PRESETS = {
  auto: { label: '自动推荐', value: null, hint: '按模型规模、CPU/GPU 与上下文动态推荐' },
  off: { label: '关闭思考（0）', value: 0, hint: '预算 0，服务级立即收尾' },
  minimal: { label: '极简 256', value: 256, hint: '最快，适合问候/短问答' },
  low: { label: '低 1024', value: 1024, hint: '日常问答' },
  medium: { label: '中 2048', value: 2048, hint: '一般推理' },
  high: { label: '高 4096', value: 4096, hint: '代码/多步任务' },
  xhigh: { label: '极高 8192', value: 8192, hint: '复杂研究/长链推理' },
  max: { label: '不限（-1）', value: -1, hint: '交给模型自然结束，不设上限' },
  custom: { label: '自定义', value: null, hint: '使用右侧自定义 token 数' },
};

const EFFORT_LEVELS = ['default', 'minimal', 'low', 'medium', 'high', 'xhigh', 'max'];
const EFFORT_LABELS = {
  default: '模型默认', minimal: '极简', low: '低', medium: '中', high: '高', xhigh: '极高', max: '最大',
};

function templateFlags(template) {
  const t = String(template || '');
  const hasEnableThinking = /enable_thinking/i.test(t);
  const hasThinkTag = /<think\b/i.test(t) || /<\/think>/i.test(t);
  const hasThinkPrompt = /\/think\b/i.test(t);
  const hasNoThinkPrompt = /\/no_think\b/i.test(t);
  const hasBudget = /thinking_budget|reasoning_budget/i.test(t);
  const hasEffort = /reasoning_effort/i.test(t);
  const hasPreserve = /preserve_thinking|supports_preserve_reasoning/i.test(t);
  const defaultTrue = /enable_thinking\s*\|\s*default\s*\(\s*true\s*\)/i.test(t)
    || /thinking\s*\|\s*default\s*\(\s*true\s*\)/i.test(t);
  return { hasEnableThinking, hasThinkTag, hasThinkPrompt, hasNoThinkPrompt, hasBudget, hasEffort, hasPreserve, defaultTrue };
}

function normalizedId(input) {
  return String(input || '').toLowerCase().replace(/[\\/]/g, '/');
}

function classify(input) {
  const name = String(input && input.name || '');
  const arch = String(input && input.arch || '');
  const pathText = String(input && (input.path || input.file) || '');
  const id = normalizedId(name + ' ' + arch + ' ' + pathText);
  const flags = templateFlags(input && input.template);
  const base = {
    family: '未知模型', kind: flags.hasThinkTag ? 'hybrid' : 'none', typeLabel: flags.hasThinkTag ? '混合思考' : '无思考',
    defaultThinking: !!flags.defaultTrue, canDisable: true, supportsEnableThinking: flags.hasEnableThinking,
    supportsSoftSwitch: flags.hasThinkPrompt && flags.hasNoThinkPrompt, supportsEffort: flags.hasEffort,
    supportsPreserve: flags.hasPreserve, effortLevels: ['default'], needsNoThinkTemplate: false,
    budgetSource: flags.hasThinkTag ? 'sampler' : 'none', flags,
    note: '按模板自动识别',
  };

  const withDefaults = (family, kind, defaults) => Object.assign({}, base, defaults, {
    family,
    kind,
    typeLabel: kind === 'none' ? '无思考' : kind === 'always' ? '始终思考' : '混合思考',
    canDisable: kind !== 'always',
    defaultThinking: kind === 'always' ? true : defaults.defaultThinking,
  });

  if (/mimo/i.test(id)) {
    return withDefaults('MiMo V2.6 · Qwen3.5 蒸馏', 'hybrid', {
      defaultThinking: true, supportsEnableThinking: true, supportsSoftSwitch: false,
      supportsEffort: false, effortLevels: ['default'], needsNoThinkTemplate: true,
      note: 'MiMo 默认开启思考；原生模板缺少生成前缀时会在关闭思考后直接 EOS，关闭思考改用预闭合 </think> 模板。',
    });
  }
  if (/deepseek[-_ ]?v4|deepseek4|deepseek-v4/i.test(id)) {
    return withDefaults('DeepSeek V4', 'hybrid', {
      defaultThinking: true, supportsEnableThinking: true, supportsSoftSwitch: false,
      supportsEffort: true, effortLevels: ['default', 'low', 'high', 'max'],
      note: 'DeepSeek V4 支持非思考 / Think High / Think Max；本地模板可通过 enable_thinking 与推理强度控制。',
    });
  }
  if (/qwen3\.5[-_ ]?omni|qwen3\.5omni/i.test(id)) {
    return withDefaults('Qwen3.5-Omni', 'none', { defaultThinking: false, note: '官方说明 Qwen3.5-Omni 不支持思考模式。' });
  }
  if (/qwen3[-_ ]?omni|qwen3omni/i.test(id)) {
    return withDefaults('Qwen3-Omni', 'none', { defaultThinking: false, note: 'Qwen3-Omni 默认不启用思考开关。' });
  }
  if (/qwen3\.5|qwen35/i.test(id)) {
    return withDefaults('Qwen3.5', 'hybrid', {
      defaultThinking: true, supportsEnableThinking: flags.hasEnableThinking, supportsSoftSwitch: false,
      supportsEffort: flags.hasEffort, effortLevels: flags.hasEffort ? ['default', 'low', 'medium', 'high', 'max'] : ['default'],
      needsNoThinkTemplate: !flags.hasEnableThinking,
      note: flags.hasEnableThinking
        ? 'Qwen3.5 默认思考；通过 enable_thinking 切换。'
        : '该 Qwen3.5 GGUF 模板没有 enable_thinking 参数，关闭思考时使用预闭合 </think> 模板。',
    });
  }
  if (/spark[-_ ]?x|spark2|spark-x/i.test(id)) {
    return withDefaults('Spark X2.6', 'hybrid', {
      defaultThinking: true, supportsEnableThinking: true, supportsSoftSwitch: false,
      supportsEffort: true, effortLevels: ['default', 'low', 'medium', 'high', 'max'],
      note: 'Spark 模板支持 enable_thinking 与 reasoning_effort；默认开启思考。',
    });
  }
  if (/lfm3|lfm2\.5|lfm[-_ ]?2/i.test(id)) {
    return withDefaults('LFM', 'hybrid', {
      defaultThinking: flags.defaultTrue, supportsEnableThinking: true, supportsSoftSwitch: false,
      supportsEffort: flags.hasEffort, effortLevels: flags.hasEffort ? EFFORT_LEVELS : ['default'],
      note: 'LFM 模板支持 enable_thinking；默认值由模板决定。',
    });
  }
  if (/glm[-_ ]?5\.3|glm[-_ ]?5|glm[-_ ]?4\.6|glm[-_ ]?4\.5|chatglm|glmedge/i.test(id)) {
    return withDefaults('GLM', 'hybrid', {
      defaultThinking: true, supportsEnableThinking: true, supportsSoftSwitch: false,
      supportsEffort: flags.hasEffort, effortLevels: flags.hasEffort ? ['default', 'low', 'medium', 'high', 'max'] : ['default'],
      note: 'GLM 新版本支持思考；GLM-5.3 一类为始终思考，是否可关闭以模板能力为准。',
    });
  }
  if (/kimi[-_ ]?k2\.7|kimi[-_ ]?k3|kimi[-_ ]?k2\.6/i.test(id)) {
    return withDefaults('Kimi K2/K3', 'hybrid', {
      defaultThinking: true, supportsEnableThinking: true, supportsSoftSwitch: false,
      supportsEffort: flags.hasEffort, effortLevels: flags.hasEffort ? ['default', 'low', 'high', 'max'] : ['default'],
      note: 'Kimi K2.7-code / K3 默认思考；部分版本可关，K3 关闭会明显降低质量。',
    });
  }
  if (/qwq|thinking-only|[-_ ]thinking\b/i.test(id)) {
    return withDefaults('QwQ / Thinking-only', 'always', {
      supportsEnableThinking: false, supportsSoftSwitch: false,
      note: '该模型训练为始终思考，不能关闭；可以限制 token 预算收尾。',
    });
  }
  if (/gpt[-_ ]?oss/i.test(id)) {
    return withDefaults('GPT-OSS', 'hybrid', {
      defaultThinking: true, supportsEnableThinking: true, supportsSoftSwitch: false,
      supportsEffort: true, effortLevels: ['default', 'low', 'medium', 'high'],
      note: 'GPT-OSS 使用 Harmony 推理强度，支持 low/medium/high。',
    });
  }
  if (/qwen3|qwen3[-_ ]?vl|fathom[-_ ]?search/i.test(id)) {
    return withDefaults('Qwen3', 'hybrid', {
      defaultThinking: false, supportsEnableThinking: true, supportsSoftSwitch: flags.hasNoThinkPrompt,
      supportsEffort: flags.hasEffort, effortLevels: ['default'], budgetSource: 'sampler',
      note: 'Qwen3 默认不思考，可用 enable_thinking 或 /think、/no_think 切换。',
    });
  }
  if (/qwen2\.5|qwen2|qwen2vl|qwen25/i.test(id)) {
    return withDefaults('Qwen2.5 / Qwen2', 'none', { defaultThinking: false, note: '该系列通常没有可切换的思考段。' });
  }

  if (!flags.hasThinkTag) {
    return withDefaults('未知模型', 'none', { defaultThinking: false, note: '模板没有思考标签，不发送思考参数。' });
  }
  return withDefaults('未知思考模型', 'hybrid', {
    defaultThinking: flags.defaultTrue,
    supportsEnableThinking: flags.hasEnableThinking,
    supportsSoftSwitch: flags.hasThinkPrompt && flags.hasNoThinkPrompt,
    supportsEffort: flags.hasEffort,
    effortLevels: flags.hasEffort ? ['default', 'low', 'medium', 'high', 'max'] : ['default'],
    needsNoThinkTemplate: !flags.hasEnableThinking,
    note: '模板含思考标签，按模板能力自动处理。',
  });
}

// 推荐只给出默认值；用户始终可以在 UI 覆盖。CPU 上模型越大，推荐预算越保守。
function recommend(profile, opts) {
  const o = opts || {};
  if (!profile || profile.kind === 'none') {
    return { preset: 'off', budget: 0, effort: 'default', mode: 'off', reason: '模型无思考能力' };
  }
  const paramsB = (Number(o.params) || 0) / 1e9;
  const gpu = !!(o.backend && o.backend.available);
  let budget;
  if (profile.family.indexOf('DeepSeek') >= 0) budget = gpu ? 4096 : 1024;
  else if (paramsB >= 16) budget = gpu ? 2048 : 512;
  else if (paramsB >= 8) budget = gpu ? 1024 : 512;
  else if (paramsB >= 3) budget = gpu ? 2048 : 1024;
  else budget = gpu ? 4096 : 2048;
  const ctx = Number(o.ctx) || 0;
  if (ctx > 0) budget = Math.min(budget, Math.max(256, Math.floor(ctx / 8 / 128) * 128));
  budget = Math.max(128, Math.floor(budget / 128) * 128);
  const effort = profile.supportsEffort ? (gpu ? 'high' : 'low') : 'default';
  const mode = profile.kind === 'always' ? 'on' : (profile.defaultThinking ? 'auto' : 'auto');
  return {
    preset: 'auto', budget, effort, mode,
    reason: (gpu ? '检测到 GPU 后端' : '纯 CPU 后端') + '，按 ' + (paramsB ? paramsB.toFixed(1) + 'B 模型' : '模型体量') + '推荐',
  };
}

function normalizeMode(value, profile, legacyDeepThinking) {
  let mode = ['auto', 'on', 'off'].includes(value) ? value : '';
  if (!mode) mode = legacyDeepThinking === true ? 'on' : legacyDeepThinking === false ? 'off' : 'auto';
  if (profile && profile.kind === 'none') return 'off';
  if (profile && profile.kind === 'always') return 'on';
  return mode;
}

function resolve(settings, profile, opts) {
  const s = settings || {};
  const p = profile || classify({});
  const o = opts || {};
  const mode = normalizeMode(s.thinkingMode, p, s.deepThinking);
  let enabled = mode === 'on' || (mode === 'auto' && !!p.defaultThinking);
  const rec = recommend(p, Object.assign({}, o, { params: o.params || s.chatParams || 0 }));
  const preset = BUDGET_PRESETS[s.thinkingBudgetPreset] ? s.thinkingBudgetPreset : 'auto';
  let budget;
  if (preset === 'auto') budget = rec.budget;
  else if (preset === 'custom') budget = Number(s.reasoningBudget);
  else budget = BUDGET_PRESETS[preset].value;
  if (!Number.isFinite(budget)) budget = rec.budget;
  if (budget < -1) budget = -1;
  if (!enabled) budget = 0;
  // 生成上限有限时，思考不能把预算全吃掉；至少给最终正文留 30%。
  const maxTokens = Math.max(0, Number(s.maxTokens) || 0);
  if (maxTokens > 0 && enabled) {
    const cap = Math.max(0, maxTokens - Math.max(24, Math.floor(maxTokens * 0.3)));
    if (budget < 0 || budget > cap) budget = cap;
    if (budget === 0) enabled = false;
  }
  // 无思考能力的模型不要往服务传无意义的预算；始终思考的模型不能关闭，只限制预算。
  if (p.kind === 'none') budget = 0;
  if (p.kind !== 'always' && budget === 0) enabled = false;
  let effort = s.reasoningEffort || 'default';
  if (!p.supportsEffort) effort = 'default';
  else if (!(p.effortLevels || EFFORT_LEVELS).includes(effort)) effort = rec.effort;
  const reasoningMode = p.kind === 'none' ? 'auto' : (mode === 'off' && p.canDisable ? 'off' : mode === 'on' ? 'on' : 'auto');
  const effectiveMode = p.kind === 'always' ? 'on' : (enabled ? 'on' : (p.kind === 'none' ? 'off' : 'off'));
  let requestKwargs = null;
  if (p.kind !== 'none' && p.supportsEnableThinking) {
    if (mode === 'on') requestKwargs = { enable_thinking: true };
    else if (mode === 'off') requestKwargs = { enable_thinking: false };
  }
  return {
    profile: p,
    mode,
    enabled,
    effectiveMode,
    reasoningMode,
    budget,
    budgetPreset: preset,
    effort,
    format: s.reasoningFormat || 'deepseek',
    preserve: s.reasoningPreserve !== false,
    useNoThinkTemplate: !!p.needsNoThinkTemplate && !enabled,
    recommendation: rec,
    requestKwargs,
    note: p.note,
    warning: ((s.thinkingMode === 'off' || (s.thinkingMode === undefined && s.deepThinking === false)) && p.kind === 'always') ? '该模型始终思考，无法真正关闭；预算仍会生效。' : '',
  };
}

function profileFor(modelPath, meta) {
  if (meta && meta.thinking) return meta.thinking;
  return classify({ name: modelPath ? require('path').basename(String(modelPath)) : '', path: modelPath, template: '' });
}

module.exports = { BUDGET_PRESETS, EFFORT_LEVELS, EFFORT_LABELS, templateFlags, classify, recommend, resolve, profileFor };
