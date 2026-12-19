'use strict';

const schema = require('../core/settings-schema').DEFAULTS;
const advisor = require('../core/model-advisor');
const aux = require('../core/auxmodel');

// 1) 新设置必须有默认值，避免 store 合并后 undefined 传到 llama-server。
const need = ['auxModel', 'auxMmproj', 'auxCtx', 'auxPort', 'auxLoadTimeoutSec', 'auxTimeoutSec',
  'mediaEngine', 'searchModel', 'searchMmproj', 'searchCtx', 'searchPort', 'searchLoadTimeoutSec',
  'searchTimeoutSec', 'searchPlanner'];
for (const k of need) if (!(k in schema)) throw new Error('missing setting: ' + k);
const needSpecial = ['visionEngine', 'visionModel', 'visionMmproj', 'visionCtx', 'visionPort',
  'asrEngine', 'asrModel', 'asrMmproj', 'translateEngine', 'translateModel',
  'coderEngine', 'coderModel', 'coderCtx', 'coderPort', 'coderLoadTimeoutSec', 'coderTimeoutSec',
  'musicEngine', 'musicModel', 'musicGenUrl', 'ttsEngine', 'ttsApiUrl', 'imageEngine',
  'visionMaxTokens', 'asrMaxTokens', 'translateMaxTokens', 'coderMaxTokens', 'musicMaxTokens'];
for (const k of needSpecial) if (!(k in schema)) throw new Error('missing special setting: ' + k);
if (schema.visionPort !== 18083 || schema.asrPort !== 18084 || schema.translatePort !== 18085 || schema.coderPort !== 18087 || schema.musicPort !== 18086) {
  throw new Error('special model port default mismatch');
}
if (Number(schema.visionTimeoutSec) < 600 || Number(schema.musicTimeoutSec) < 600) {
  throw new Error('CPU vision/audio request timeout defaults should leave room for prefill');
}
if (aux.configured('vision', schema)) throw new Error('vision should be unconfigured by default');
if (schema.auxPort !== 18081 || schema.searchPort !== 18082) throw new Error('aux/search port default mismatch');

// 2) 图片数据既支持 data URL，也支持拖拽进来的裸 base64。
const prefixed = aux.normalizeImage('AAAA');
if (!prefixed.startsWith('data:image/png;base64,')) throw new Error('raw base64 not normalized');
const passthrough = 'data:image/jpeg;base64,BBBB';
if (aux.normalizeImage(passthrough) !== passthrough) throw new Error('data URL changed');

// 3b) 多模态必须带非零温度与重复惩罚，避免 CPU 贪心解码陷入重复 token（Qwen2.5-VL 实测）。
const src = require('fs').readFileSync(require('path').join(__dirname, '..', 'core', 'auxmodel.js'), 'utf8');
if (!/temperature: \(opts && Number\.isFinite/.test(src)) throw new Error('aux chat temperature not configurable');
if (!/body\.repeat_penalty = Number\(opts\.repeatPenalty\)/.test(src)) throw new Error('aux chat repeat penalty missing');
if (!/maxTokens: roleMaxTokens\(settings, r, 700\), temperature: 0\.2/.test(src)) throw new Error('vision should use non-greedy temperature');

// 3c) 图片已被视觉模型转成文字时，不能再把 ASR/TTS 工具暴露给主模型，
// 否则“转写截图文字”会被误判成 audio_transcribe（0.1.74 实测复现并修复）。
const agent = require('../core/agent');
const names = agent.selectToolSchemas({ toolSchemaLimit: 6 }, '只转写这张截图里能看清的文字', [],
  [{ type: 'text', text: '[图片内容（由专用视觉模型识别）]\n桌面图标' }])
  .map(s => s.function.name);
if (names.includes('audio_transcribe')) throw new Error('image-only turn must not expose audio_transcribe');
if (names.includes('tts_file')) throw new Error('image-only turn must not expose tts_file');

// 3) 模型建议必须给出辅助/搜索两档，并且都能下载。
const r = advisor.advise({ profile: 'cpu16', hardware: { memGB: 16 }, models: [] });
for (const key of ['aux', 'search']) {
  const x = r.roles.find(y => y.key === key);
  if (!x) throw new Error('missing role: ' + key);
  if (!x.downloadUrl) throw new Error('missing downloadUrl: ' + key);
}

// 4) 装了同名文件时要能填入对应槽位，而不是只填主模型。
const lfm = { name: 'LFM3-Omni-2B.Q5_K_M.gguf', path: 'D:/m/lfm.gguf', size: 1.2 * 1024 ** 3 };
const mm = { name: 'LFM3-Omni-2B.mmproj-bf16.gguf', path: 'D:/m/lfm-mm.gguf', size: 0.9 * 1024 ** 3, mmproj: true };
const fathom = { name: 'Fathom-Search-4B-q5_k_m.gguf', path: 'D:/m/fathom.gguf', size: 3 * 1024 ** 3 };
const r2 = advisor.advise({ profile: 'cpu16', hardware: { memGB: 16 }, models: [lfm, mm, fathom] });
if (r2.patch.auxModel !== 'D:/m/lfm.gguf') throw new Error('aux patch mismatch');
if (r2.patch.auxMmproj !== 'D:/m/lfm-mm.gguf') throw new Error('aux mmproj patch mismatch');
if (r2.patch.searchModel !== 'D:/m/fathom.gguf') throw new Error('search patch mismatch');

console.log('aux model checks passed');
aux.ping(schema, 'vision').then(r => {
  if (!r.ok || !r.skipped) throw new Error('unconfigured vision ping should skip');
  if (r.label !== '视觉读取模型') throw new Error('skip result should carry role label');
  console.log('aux ping skip passed');
}).catch(e => { console.error(e); process.exit(1); });
