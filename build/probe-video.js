// 视频生成实测：本地文生视频，最小参数先确认链路通不通。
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
    const ws = path.join(os.tmpdir(), 'aicoder-vid-' + Date.now());
    fs.mkdirSync(ws, { recursive: true });
    const ctx = { workspace: ws, settings };
    const t0 = Date.now();
    const r = await require(P + 'tools/video_generate').run({
      prompt: '一只橘猫在窗台上转头看向镜头，阳光温暖',
      out: '视频.mp4', engine: 'local', width: 256, height: 256, frames: 9, steps: 4,
    }, ctx);
    say('生成', 'ok=' + r.ok + ' 用时=' + Math.round((Date.now() - t0) / 1000) + '秒\n' + String(r.output || '').slice(0, 500));
    const f = path.join(ws, '视频.mp4');
    if (fs.existsSync(f)) {
      say('产物', f + ' 大小 ' + fs.statSync(f).size + ' 字节');
      say('留档', '视频保留在：' + ws);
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
