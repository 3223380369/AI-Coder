// 只测语音转写，确认本地模型能否真的把一句中文转出来。
const app = require('electron').app;
const fs = require('fs');
const os = require('os');
const path = require('path');
const P = 'D:/codeagent/pc/';
const store = require(P + 'core/store');

app.commandLine.appendSwitch('disable-gpu');
app.whenReady().then(async () => {
  const out = [];
  const say = (a, b) => out.push('【' + a + '】' + b);
  try {
    store.init(app);
    const settings = store.getSettings();
    const ws = path.join(os.tmpdir(), 'aicoder-asr-' + Date.now());
    fs.mkdirSync(ws, { recursive: true });
    fs.copyFileSync('D:\\codeagent\\build\\test-speech.wav', path.join(ws, '测试语音.wav'));
    const ctx = { workspace: ws, settings };
    const t0 = Date.now();
    const r = await require(P + 'tools/audio_transcribe').run({ path: '测试语音.wav' }, ctx);
    say('转写结果', 'ok=' + r.ok + ' 用时=' + Math.round((Date.now() - t0) / 1000) + '秒\n' + String(r.output || '').slice(0, 600));
    fs.rmSync(ws, { recursive: true, force: true });
  } catch (e) {
    say('出错', String(e && e.message || e));
  }
  console.log(out.join('\n'));
  app.exit(0);
});
