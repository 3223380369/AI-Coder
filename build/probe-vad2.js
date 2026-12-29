const fs = require('fs');
const { EventEmitter } = require('events');
const { PassThrough } = require('stream');
const cp = require('child_process');
const captured = [];
const orig = cp.spawn;
cp.spawn = function (cmd, argv) {
  captured.push({ cmd: String(cmd), argv: argv.map(String) });
  const p = new EventEmitter();
  p.stdout = new PassThrough();
  p.stderr = new PassThrough();
  p.kill = () => {};
  p.pid = 9999;
  setTimeout(() => { p.emit('exit', 1, null); p.emit('close', 1, null); }, 80);
  return p;
};
const ae = require('D:/codeagent/pc/core/audio-engine.js');
const ws = 'D:/codeagent/build/vad-ws';
fs.mkdirSync(ws, { recursive: true });
const wav = ws + '/b.wav';
fs.writeFileSync(wav, Buffer.alloc(3000));
const fakeVad = ws + '/自备静音检测.bin';
fs.writeFileSync(fakeVad, 'x');
const model = 'D:/codeagent/dl/asr/qwen3-asr-1.7b-q8_0.gguf';

const show = (tag) => {
  const last = captured[captured.length - 1];
  const line = (last ? last.argv.join(' ') : '');
  const m = line.match(/[a-z0-9_]+\.vad_model_path=(\S+)/);
  console.log(tag + '：' + (m ? '传了静音检测文件 ' + m[1] : '没传静音检测参数'));
};

(async () => {
  const base = { asrLocalModel: model, asrLocalVad: true, asrVadModel: '', asrLocalBackend: 'cpu', asrLocalThreads: 2 };
  await ae.runSpeech('asr', base, { audio: wav }, { workspace: ws, settings: base, onStatus: () => {} });
  show('不填时（用自带的）');
  const s2 = Object.assign({}, base, { asrVadModel: fakeVad });
  await ae.runSpeech('asr', s2, { audio: wav }, { workspace: ws, settings: s2, onStatus: () => {} });
  show('填了自备文件时');
  cp.spawn = orig;
})();
