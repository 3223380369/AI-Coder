// 失败场景：模型文件不存在、输出路径越界，必须给中文说明而不是卡住或英文报错。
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
    const base = store.getSettings();
    const ws = path.join(os.tmpdir(), 'aicoder-fail-' + Date.now());
    fs.mkdirSync(ws, { recursive: true });

    // 1 图片模型路径写错
    const s1 = Object.assign({}, base, { imageLocalModel: 'D:\\codeagent\\dl\\z-image\\根本不存在.gguf' });
    let t0 = Date.now();
    let r = await require(P + 'tools/image_generate').run({ prompt: '一只猫', out: '甲.png', steps: 2 }, { workspace: ws, settings: s1 });
    say('图片模型缺失', 'ok=' + r.ok + ' 用时=' + Math.round((Date.now() - t0) / 1000) + '秒 说明=' + String(r.output || '').slice(0, 160));

    // 2 图片输出跑到工作区外
    r = await require(P + 'tools/image_generate').run({ prompt: '一只猫', out: '../跑出去.png' }, { workspace: ws, settings: base });
    say('图片输出越界', 'ok=' + r.ok + ' 说明=' + String(r.output || '').slice(0, 120));

    // 3 视频模型路径写错
    const s2 = Object.assign({}, base, { videoLocalModel: 'D:\\codeagent\\dl\\wan21-t2v-1.3b\\不存在.gguf' });
    t0 = Date.now();
    r = await require(P + 'tools/video_generate').run({ prompt: '一只猫', out: '乙.mp4', engine: 'local', frames: 5, steps: 2 }, { workspace: ws, settings: s2 });
    say('视频模型缺失', 'ok=' + r.ok + ' 用时=' + Math.round((Date.now() - t0) / 1000) + '秒 说明=' + String(r.output || '').slice(0, 160));

    // 4 语音合成：空文本
    r = await require(P + 'tools/tts_file').run({ text: '   ' }, { workspace: ws, settings: base });
    say('合成空文本', 'ok=' + r.ok + ' 说明=' + String(r.output || '').slice(0, 100));

    fs.rmSync(ws, { recursive: true, force: true });
  } catch (e) {
    say('抛出异常', String(e && e.message || e));
  }
  console.log(out.join('\n'));
  app.exit(0);
});
