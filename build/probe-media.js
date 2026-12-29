// 媒体链路实测第一步：音频元信息与语音转写，含“文件不存在”的报错是否清楚。
const app = require('electron').app;
const fs = require('fs');
const os = require('os');
const path = require('path');
const P = 'D:/codeagent/pc/';
const store = require(P + 'core/store');

app.commandLine.appendSwitch('disable-gpu');
const say = (a, b) => console.log('【' + a + '】' + b);
const load = n => require(P + 'tools/' + n);

app.whenReady().then(async () => {
  store.init(app);
  const settings = store.getSettings();
  const ws = path.join(os.tmpdir(), 'aicoder-media-' + Date.now());
  fs.mkdirSync(ws, { recursive: true });
  const src = 'D:\\codeagent\\build\\test-speech.wav';
  fs.copyFileSync(src, path.join(ws, '测试语音.wav'));
  const ctx = { workspace: ws, settings, flags: {}, settingsIn: settings };

  // 1 音频元信息
  let r = await load('media_probe').run({ path: '测试语音.wav' }, ctx);
  say('音频信息', 'ok=' + r.ok + '\n' + String(r.output || r.error || '').slice(0, 400));

  // 2 元信息：文件不存在
  r = await load('media_probe').run({ path: '没有这个.wav' }, ctx);
  say('信息不存在', 'ok=' + r.ok + ' 说明=' + String(r.output || r.error || '').slice(0, 80));

  // 3 语音转写
  const t0 = Date.now();
  r = await load('audio_transcribe').run({ path: '测试语音.wav' }, ctx);
  say('语音转写', 'ok=' + r.ok + ' 耗时=' + Math.round((Date.now() - t0) / 1000) + '秒\n' + String(r.output || r.error || '').slice(0, 500));

  // 4 转写：文件不存在
  r = await load('audio_transcribe').run({ path: '没有这个.wav' }, ctx);
  say('转写不存在', 'ok=' + r.ok + ' 说明=' + String(r.output || r.error || '').slice(0, 80));

  fs.rmSync(ws, { recursive: true, force: true });
  say('收尾', '清理完成');
  app.exit(0);
});
