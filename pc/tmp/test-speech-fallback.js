const ae = require('../core/audio-engine');
const s = {
  asrLocalRuntime: 'D:\\codeagent\\pc\\runtime\\audio',
  asrLocalModel: 'D:\\codeagent\\dl\\asr\\qwen3-asr-1.7b-q8_0.gguf',
  asrLocalModelDir: 'D:\\codeagent\\dl\\asr',
  asrLocalBackend: 'auto',
  asrLocalThreads: 12,
  asrLanguage: 'zh',
  asrLocalVad: false,
  asrLocalTimeoutSec: 600,
};
ae.runSpeech('asr', s, {
  audio: 'D:\\codeagent\\pc\\tmp\\asr-test-zh-16k.wav',
  language: 'zh',
}, { workspace: 'D:\\codeagent\\pc\\tmp' }).then(r => {
  console.log(JSON.stringify({ ok: r.ok, text: r.text, backend: r.backend, fallback: r.fallback, elapsedMs: r.elapsedMs, error: r.error, logTail: String(r.logs || '').slice(-600) }, null, 2));
}).catch(e => { console.error(e); process.exit(1); });
