// 图片编辑、音频编辑、元信息三件套的边界核验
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
    const ws = path.join(os.tmpdir(), 'aicoder-med-' + Date.now());
    fs.mkdirSync(ws, { recursive: true });
    const ctx = { workspace: ws, settings };
    const img = 'C:\\Users\\ADMINI~1\\AppData\\Local\\Temp\\aicoder-img-1798194084606\\猫.png';
    const wav = 'D:\\codeagent\\build\\test-speech.wav';

    // 图片缩放 + 转 webp
    let r = await require(P + 'tools/image_edit').run({ path: img, out: '小图.webp', mode: 'resize', width: 256, height: 256, quality: 82 }, ctx);
    say('图片缩放转格式', 'ok=' + r.ok + ' ' + String(r.output || '').slice(0, 120));
    const small = path.join(ws, '小图.webp');
    if (fs.existsSync(small)) say('产物', '小图.webp ' + fs.statSync(small).size + ' 字节');

    // 图片对不存在的文件
    r = await require(P + 'tools/image_edit').run({ path: '没有这张图.png', out: 'x.png', mode: 'resize', width: 100 }, ctx);
    say('图片源缺失', 'ok=' + r.ok + ' ' + String(r.output || '').slice(0, 100));

    // 音频裁剪前 5 秒
    r = await require(P + 'tools/audio_edit').run({ path: wav, out: '前五秒.wav', mode: 'trim', start: 0, end: 5 }, ctx);
    say('音频裁剪', 'ok=' + r.ok + ' ' + String(r.output || '').slice(0, 140));
    const cut = path.join(ws, '前五秒.wav');
    if (fs.existsSync(cut)) say('产物', '前五秒.wav ' + fs.statSync(cut).size + ' 字节');

    // 音频格式转换
    r = await require(P + 'tools/audio_edit').run({ path: wav, out: '转换.mp3', mode: 'convert', bitrate: '96k' }, ctx);
    say('音频转格式', 'ok=' + r.ok + ' ' + String(r.output || '').slice(0, 120));

    // 音频源缺失
    r = await require(P + 'tools/audio_edit').run({ path: '没有这个音频.wav', out: 'y.wav', mode: 'convert' }, ctx);
    say('音频源缺失', 'ok=' + r.ok + ' ' + String(r.output || '').slice(0, 100));

    // 元信息：正常文件
    r = await require(P + 'tools/media_probe').run({ path: wav }, ctx);
    say('元信息正常', 'ok=' + r.ok + ' ' + String(r.output || '').replace(/\n/g, ' | ').slice(0, 160));

    // 元信息：不存在文件
    try {
      r = await require(P + 'tools/media_probe').run({ path: '不存在的音频.wav' }, ctx);
      say('元信息缺失文件', 'ok=' + r.ok + ' ' + String(r.output || '').slice(0, 100));
    } catch (e) {
      say('元信息缺失文件', '抛异常了：' + String(e && e.message || e));
    }

    fs.rmSync(ws, { recursive: true, force: true });
  } catch (e) {
    say('整体异常', String(e && e.message || e));
  }
  console.log(out.join('\n'));
  app.exit(0);
});
