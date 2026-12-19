'use strict';

// 真实路径/参数级单测：不 mock 模型推理，只验证不伪造、不写死的契约。
const fs = require('fs');
const os = require('os');
const path = require('path');
const assert = require('assert');
const audio = require('../core/audio-engine');
const musicService = require('../core/music-service');

const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'audio-engine-'));
const runtime = path.join(tmp, 'runtime');
fs.mkdirSync(runtime, { recursive: true });
fs.writeFileSync(path.join(runtime, 'audiocpp_cli.exe'), 'stub');
const model = path.join(tmp, 'ace-music.gguf');
fs.writeFileSync(model, 'stub-model');
const settings = {
  musicLocalRuntime: runtime,
  musicLocalModel: model,
  musicLocalFamily: 'ace_music',
  musicLocalBackend: 'cpu',
  musicLocalThreads: 6,
  musicLocalDurationSec: 12,
  musicLocalSteps: 8,
  musicLocalMemSaver: true,
};
const st = audio.status(settings);
assert.equal(st.ready, true);
assert.equal(st.family, 'ace_music');
const plan = audio.buildArgs({ prompt: '钢琴与弦乐', lyrics: '第一句' }, settings, path.join(tmp, 'out.wav'));
assert.equal(plan.argv.includes('--task'), true);
assert.equal(plan.argv.includes('ace_music'), true);
assert.equal(plan.argv.includes('duration_sec=12'), true);
assert.equal(plan.argv.includes('lyrics=第一句'), true);
assert.equal(plan.argv.includes('--threads'), true);
assert.equal(plan.argv[plan.argv.indexOf('--threads') + 1], '6');
assert.equal(plan.argv.includes('mem_saver=true'), true);
assert.equal(plan.argv[plan.argv.indexOf('--out') + 1].endsWith('out.wav'), true);

const aceStep = audio.buildArgs({ prompt: '民谣', lyrics: '早上好' }, Object.assign({}, settings, { musicLocalFamily: 'ace_step' }), path.join(tmp, 'step.wav'));
assert.equal(aceStep.argv.includes('--task-route'), true);
assert.equal(aceStep.argv.includes('text2music'), true);
assert.equal(aceStep.argv.includes('--lyrics'), true);
assert.equal(aceStep.argv.includes('--duration-seconds'), true);

const missing = audio.status({ musicLocalRuntime: path.join(tmp, 'nope') });
assert.equal(missing.ready, false);
assert.match(missing.reason, /audiocpp_cli/);

const ttsModel = path.join(tmp, 'qwen3-tts-test.gguf');
const asrModel = path.join(tmp, 'qwen3-asr-test.gguf');
fs.writeFileSync(ttsModel, 'stub-tts');
fs.writeFileSync(asrModel, 'stub-asr');
const speech = {
  ttsLocalRuntime: runtime,
  ttsLocalModel: ttsModel,
  ttsLocalFamily: 'qwen3_tts',
  ttsLocalVoice: 'serena',
  ttsLocalBackend: 'auto',
  asrLocalRuntime: runtime,
  asrLocalModel: asrModel,
  asrLocalFamily: 'qwen3_asr',
  asrLocalBackend: 'auto',
  asrLanguage: 'zh',
};
const ttsStatus = audio.speechStatus(speech, 'tts');
assert.equal(ttsStatus.ready, true);
assert.equal(ttsStatus.family, 'qwen3_tts');
const ttsPlan = audio.buildSpeechArgs('tts', speech, { text: '你好，欢迎使用本地语音。' }, { out: path.join(tmp, 'tts.wav') });
assert.equal(ttsPlan.argv[ttsPlan.argv.indexOf('--task') + 1], 'tts');
assert.equal(ttsPlan.argv[ttsPlan.argv.indexOf('--family') + 1], 'qwen3_tts');
assert.equal(ttsPlan.argv[ttsPlan.argv.indexOf('--voice-id') + 1], 'serena');
assert.equal(ttsPlan.argv[ttsPlan.argv.indexOf('--language') + 1], 'zh');
assert.equal(ttsPlan.argv[ttsPlan.argv.indexOf('--backend') + 1], 'best');
assert.equal(ttsPlan.argv.includes('--out'), true);
const ttsClone = audio.buildSpeechArgs('tts', speech, { text: '克隆测试' }, {
  out: path.join(tmp, 'clone.wav'),
  refAudio: path.join(tmp, 'ref.wav'),
  refText: '这是参考音频的原文。',
});
assert.equal(ttsClone.argv[ttsClone.argv.indexOf('--voice-ref') + 1], path.join(tmp, 'ref.wav'));
assert.equal(ttsClone.argv[ttsClone.argv.indexOf('--reference-text') + 1], '这是参考音频的原文。');
const asrStatus = audio.speechStatus(speech, 'asr');
assert.equal(asrStatus.ready, true);
const asrPlan = audio.buildSpeechArgs('asr', speech, { language: 'zh' }, { audio: path.join(tmp, 'a.wav'), textOut: path.join(tmp, 'a.txt'), segmentsOut: path.join(tmp, 'a.json') });
assert.equal(asrPlan.argv[asrPlan.argv.indexOf('--task') + 1], 'asr');
assert.equal(asrPlan.argv[asrPlan.argv.indexOf('--family') + 1], 'qwen3_asr');
assert.equal(asrPlan.argv[asrPlan.argv.indexOf('--audio') + 1].endsWith('a.wav'), true);
assert.equal(asrPlan.argv.includes('--text-out'), true);
const asrTimed = audio.buildSpeechArgs('asr', Object.assign({}, speech, { asrLocalWords: true, asrLocalVad: true }), { language: 'zh' }, {
  audio: path.join(tmp, 'a.wav'),
  textOut: path.join(tmp, 'a.txt'),
  segmentsOut: path.join(tmp, 'a.json'),
  alignModel: path.join(tmp, 'aligner.gguf'),
  vadModel: path.join(tmp, 'silero_vad'),
});
// 词级时间戳改走独立 align 任务，ASR 会话里不再塞对齐器，也不再用只属于 vad 任务的 --vad-chunks-out。
assert.equal(asrTimed.argv.includes('--vad-chunks-out'), false);
assert.equal(asrTimed.argv.includes('return_timestamps=true'), false);
assert.equal(asrTimed.argv.includes('audio_chunk_mode=vad'), true);
assert.equal(asrTimed.argv.includes('qwen3_asr.vad_model_path=' + path.join(tmp, 'silero_vad')), true);
assert.equal(typeof audio.runAlign, 'function');
assert.equal(audio.speechStatus({ ttsLocalRuntime: runtime, ttsLocalModelDir: path.join(tmp, 'empty-tts') }, 'tts').ready, false);

// 显存不足时必须回退 CPU；模型损坏、参数错误不能误触发回退。
assert.equal(audio.speechBackendOf(['--backend', 'best']), 'best');
assert.equal(audio.needsCpuFallback('best', 'ggml_vulkan: Device memory allocation of size 1056517120 failed.'), true);
assert.equal(audio.needsCpuFallback('vulkan', 'vk::Device::allocateMemory: ErrorOutOfDeviceMemory'), true);
assert.equal(audio.needsCpuFallback('cpu', 'failed to allocate'), false);
assert.equal(audio.needsCpuFallback('best', 'unknown argument: --foo'), false);
assert.equal(audio.needsCpuFallback('cuda', 'model load failed: bad magic'), false);

const py = musicService.status({ musicPython: process.execPath, musicGenModelDir: tmp });
assert.equal(py.script.endsWith('music-service.py'), true);
assert.equal(py.pythonOk, false);
assert.equal(py.ready, false);

fs.rmSync(tmp, { recursive: true, force: true });
console.log('audio-engine tests passed');
