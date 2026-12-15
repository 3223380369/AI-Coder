'use strict';

const assert = require('assert');
const fs = require('fs');
const os = require('os');
const path = require('path');
const store = require('../core/store');
const toolbox = require('../core/toolbox');
const resources = require('../core/resources');
const media = require('../core/media');
const { DEFAULTS } = require('../core/settings-schema');
const { execFileSync } = require('child_process');

const root = fs.mkdtempSync(path.join(os.tmpdir(), 'aicoder-video-'));
const ws = path.join(root, 'ws');
fs.mkdirSync(ws, { recursive: true });
store.init({ getPath: () => path.join(root, 'data') });
resources.configure(DEFAULTS);

// 用内置 ffmpeg 生成两张正常尺寸测试图，避免 1x1 图片在循环解码上的边界问题。
const ff = media.ffmpegPath;
assert.ok(ff, '内置 ffmpeg 必须可用');
for (const [name, color] of [['a.png', 'red'], ['b.png', 'blue']]) {
  execFileSync(ff, ['-hide_banner', '-y', '-f', 'lavfi', '-i', 'color=c=' + color + ':s=320x240', '-frames:v', '1', path.join(ws, name)], { stdio: 'ignore' });
}

(async () => {
  const r = await toolbox.run('video_compose', {
    images: ['a.png', 'b.png'],
    out: 'compose.mp4',
    duration: 2,
    width: 320,
    height: 240,
    fps: 12,
  }, { workspace: ws, settings: DEFAULTS });
  assert.ok(r && r.ok, '多图合成必须成功');
  const p = await media.probe(path.join(ws, 'compose.mp4'));
  assert.ok(p.duration >= 1.8, '两张图各 2 秒，合成时长不能被压成 0.1 秒；实际 ' + p.duration);
  console.log('video compose checks passed:', p.duration + 's');
})().catch(e => { console.error(e.stack || e.message); process.exit(1); });
