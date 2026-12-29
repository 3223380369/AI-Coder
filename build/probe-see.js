// 看图工具实测：一张照片、一张带文字的界面截图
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
    say('配置', '视觉模型=' + (settings.visionModel || '未设') + '；辅助多模态=' + (settings.auxModel || '未设'));
    const ws = path.join(os.tmpdir(), 'aicoder-see-' + Date.now());
    fs.mkdirSync(ws, { recursive: true });
    const ctx = { workspace: ws, settings };

    let t0 = Date.now();
    let r = await require(P + 'tools/image_understand').run({ path: 'C:\\Users\\ADMINI~1\\AppData\\Local\\Temp\\aicoder-img-1798194084606\\猫.png' }, ctx);
    say('看照片', 'ok=' + r.ok + ' 用时=' + Math.round((Date.now() - t0) / 1000) + '秒\n' + String(r.output || '').slice(0, 600));

    t0 = Date.now();
    r = await require(P + 'tools/image_understand').run({ path: 'C:\\Users\\Administrator\\AppData\\Local\\Doubao\\User Data\\ClipboardTemp\\6032c4ff-b88a-4a2f-b35f-ea63276b758c.png', prompt: '逐字提取这张截图里的中文文字，尤其是价格数字和来源编号。' }, ctx);
    say('看截图取字', 'ok=' + r.ok + ' 用时=' + Math.round((Date.now() - t0) / 1000) + '秒\n' + String(r.output || '').slice(0, 800));

    r = await require(P + 'tools/image_understand').run({ path: '根本没有.jpg' }, ctx);
    say('图片不存在', 'ok=' + r.ok + ' ' + String(r.output || '').slice(0, 80));

    r = await require(P + 'tools/image_understand').run({ path: 'D:\\codeagent\\build\\probe-see.js' }, ctx);
    say('不是图片', 'ok=' + r.ok + ' ' + String(r.output || '').slice(0, 80));

    fs.rmSync(ws, { recursive: true, force: true });
  } catch (e) {
    say('整体异常', String(e && e.message || e));
  }
  console.log(out.join('\n'));
  app.exit(0);
});
