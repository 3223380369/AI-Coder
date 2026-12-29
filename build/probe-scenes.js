// 分镜最多几个画面：给 5 张图，上限设 2，成片应只由 2 段拼成
const fs = require('fs');
const path = require('path');
const vg = require('D:/codeagent/pc/tools/video_generate.js');
const ws = 'D:/codeagent/build/vidscenes';
fs.rmSync(ws, { recursive: true, force: true });
fs.mkdirSync(path.join(ws, 'in'), { recursive: true });
// 1x1 透明 PNG，放大后够用
const png = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==', 'base64');
const imgs = [];
for (let i = 1; i <= 5; i++) {
  const rel = 'in/' + i + '.png';
  fs.writeFileSync(path.join(ws, rel), png);
  imgs.push(rel);
}
(async () => {
  const ctx = { workspace: ws, settings: {}, log: () => {} };
  const r = await vg.run({
    prompt: '海边日落', images: imgs, engine: 'storyboard',
    width: 320, height: 180, fps: 5, duration: 1, count: 5,
  }, Object.assign({}, ctx, { settings: { videoMaxScenes: 2, videoLocalModel: '', imageInfoChartLocal: false } }));
  console.log('返回：' + (r.ok ? '成功' : '失败 ' + String(r.output).slice(0, 100)));
  if (r.ok) {
    const m = r.meta || {};
    console.log('成片信息：' + JSON.stringify(m).slice(0, 200));
    console.log('成片文件：' + (r.files || []).join('、'));
  }
})();
