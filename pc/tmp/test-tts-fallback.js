const ae = require('../core/audio-engine');
const s = {
  ttsLocalRuntime: 'D:\\codeagent\\pc\\runtime\\audio',
  ttsLocalModel: 'D:\\codeagent\\dl\\tts\\qwen3-tts-12hz-1.7b-customvoice-q8_0.gguf',
  ttsLocalModelDir: 'D:\\codeagent\\dl\\tts',
  ttsLocalBackend: 'auto',
  ttsLocalThreads: 12,
  ttsLocalVoice: 'serena',
  ttsLocalSpeed: 1,
  ttsLocalMemSaver: true,
  ttsLocalTimeoutSec: 300,
};
ae.runSpeech('tts', s, {
  text: '你好，我是AI码匠。现在开始测试本地中文语音合成。',
  path: 'D:\\codeagent\\pc\\tmp\\tts-product-zh.wav',
  voice: 'serena',
  language: 'zh',
}, { workspace: 'D:\\codeagent\\pc\\tmp' }).then(r => {
  console.log(JSON.stringify({ ok: r.ok, file: r.file, bytes: r.bytes, backend: r.backend, fallback: r.fallback, elapsedMs: r.elapsedMs, error: r.error, logTail: String(r.logs || '').slice(-600) }, null, 2));
}).catch(e => { console.error(e); process.exit(1); });
