// 只测音频元信息，确认基础链路多久返回。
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
    const ws = path.join(os.tmpdir(), 'aicoder-mp-' + Date.now());
    fs.mkdirSync(ws, { recursive: true });
    fs.copyFileSync('D:\\codeagent\\build\\test-speech.wav', path.join(ws, '测试语音.wav'));
    const ctx = { workspace: ws, settings };
    const t0 = Date.now();
    let r = await require(P + 'tools/media_probe').run({ path: '测试语音.wav' }, ctx);
    say('音频信息', 'ok=' + r.ok + ' 耗时=' + (Date.now() - t0) + '毫秒\n' + String(r.output || '').slice(0, 300));
    r = await require(P + 'tools/media_probe').run({ path: '没有这个.wav' }, ctx);
    say('信息不存在', 'ok=' + r.ok + ' 说明=' + String(r.output || '').slice(0, 80));
    fs.rmSync(ws, { recursive: true, force: true });
  } catch (e) {
    say('出错', String(e && e.message || e));
  }
  console.log(out.join('\n'));
  app.exit(0);
});
