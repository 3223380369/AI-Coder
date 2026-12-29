// 音乐生成实测：最短时长、最少步数，先确认本地引擎能出声。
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
    const ws = path.join(os.tmpdir(), 'aicoder-mus-' + Date.now());
    fs.mkdirSync(ws, { recursive: true });
    const ctx = { workspace: ws, settings };
    const t0 = Date.now();
    const r = await require(P + 'tools/music_generate').run({
      prompt: '轻快的钢琴独奏，温暖安静', path: '曲子.wav', duration: 8, steps: 8,
    }, ctx);
    say('生成', 'ok=' + r.ok + ' 用时=' + Math.round((Date.now() - t0) / 1000) + '秒\n' + String(r.output || '').slice(0, 400));
    const f = path.join(ws, '曲子.wav');
    if (fs.existsSync(f)) {
      say('产物', f + ' 大小 ' + fs.statSync(f).size + ' 字节');
      say('留档', '音频保留在：' + ws);
    } else {
      say('产物', '没有生成文件');
      fs.rmSync(ws, { recursive: true, force: true });
    }
  } catch (e) {
    say('出错', String(e && e.message || e));
  }
  console.log(out.join('\n'));
  app.exit(0);
});
