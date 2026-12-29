// 音乐分析实测：刚生成的 8 秒钢琴曲
const app = require('electron').app;
const os = require('os');
const fs = require('fs');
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
    const ws = path.join(os.tmpdir(), 'aicoder-ma-' + Date.now());
    fs.mkdirSync(ws, { recursive: true });
    const ctx = { workspace: ws, settings };
    let t0 = Date.now();
    const r = await require(P + 'tools/music_analyze').run({
      path: 'C:\\Users\\ADMINI~1\\AppData\\Local\\Temp\\aicoder-mus-1798194379193\\曲子.wav',
    }, ctx);
    say('分析音乐', 'ok=' + r.ok + ' 用时=' + Math.round((Date.now() - t0) / 1000) + '秒\n' + String(r.output || '').slice(0, 900));
    fs.rmSync(ws, { recursive: true, force: true });
  } catch (e) {
    say('整体异常', String(e && e.message || e));
  }
  console.log(out.join('\n'));
  app.exit(0);
});
