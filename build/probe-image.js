// 图片生成实测：本地扩散，小尺寸少步数，先确认链路能不能出图。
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
    const ws = path.join(os.tmpdir(), 'aicoder-img-' + Date.now());
    fs.mkdirSync(ws, { recursive: true });
    const ctx = { workspace: ws, settings };
    const t0 = Date.now();
    const r = await require(P + 'tools/image_generate').run({
      prompt: '一只橘色的猫坐在窗台上，阳光洒进来，写实照片',
      out: '猫.png', width: 512, height: 512, steps: 4, count: 1,
    }, ctx);
    say('出图', 'ok=' + r.ok + ' 用时=' + Math.round((Date.now() - t0) / 1000) + '秒\n' + String(r.output || '').slice(0, 400));
    const f = path.join(ws, '猫.png');
    if (fs.existsSync(f)) {
      const st = fs.statSync(f);
      say('产物', f + ' 大小 ' + st.size + ' 字节');
      say('留档', '图片保留在临时目录：' + ws);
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
