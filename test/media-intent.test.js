'use strict';
const assert = require('assert');
const agent = require('../core/agent');

const image = agent.hasMediaIntent('请生成两张中文信息图，放到工作区');
assert.strictEqual(image.image, true, '应识别生成信息图');
assert.strictEqual(image.count, 2, '应识别两张');
assert.strictEqual(image.video, false, '纯图片任务不应误判视频');

const video = agent.hasMediaIntent('调研完成后合成一段两分钟的中文旁白短视频');
assert.strictEqual(video.video, true, '应识别视频');
assert.strictEqual(video.duration, 120, '应识别两分钟');

const edit = agent.hasMediaIntent('请编辑这张图片，裁剪成正方形');
assert.strictEqual(edit.image, false, '图片编辑不应触发重新生图');

const read = agent.hasMediaIntent('请读取这段视频并转写文字');
assert.strictEqual(read.video, false, '读取/转写不应触发生成视频');

const both = agent.hasMediaIntent('生成三张中文海报，再做一段短视频');
assert.strictEqual(both.image, true);
assert.strictEqual(both.video, true);
assert.strictEqual(both.count, 3);
assert.strictEqual(agent.mediaCount('两张图'), 2);
assert.strictEqual(agent.mediaCount('四幅'), 4);
assert.strictEqual(agent.mediaCount('一张'), 1);
assert.strictEqual(agent.mediaCount('六张图', { imageMaxCount: 8 }), 6, '六张不应再被固定 4 张截断');
assert.strictEqual(agent.mediaCount('六张图', { imageMaxCount: 4 }), 4, '仍应尊重用户设置的最大张数');
assert.strictEqual(agent.hasMediaIntent('生成六张中文海报', { imageMaxCount: 8 }).count, 6);
console.log('media intent checks passed');
