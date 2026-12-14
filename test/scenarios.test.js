'use strict';

const assert = require('assert');
const intent = require('../core/intent');
const agent = require('../core/agent');

const settings = { toolSchemaLimit: 6 };
const cases = [
  {
    name: '纯项目扫描：不联网、不生图、不生成视频',
    q: '请用项目地图工具扫描当前工作区，列出主要目录、入口文件和测试线索，不要联网搜索',
    must: ['project_index'],
    mustNot: ['search_web', 'fetch_url', 'image_generate', 'image_edit', 'video_generate'],
  },
  {
    name: '项目 + 图片：保留图片工具，去掉联网工具',
    q: '在项目里生成封面图并写入 assets',
    must: ['image_generate', 'image_edit'],
    mustNot: ['search_web', 'fetch_url'],
  },
  {
    name: '项目 + 视频：保留视频工具',
    q: '给项目做一个演示视频，改 README 并运行测试',
    must: ['video_generate', 'video_edit'],
    mustNot: ['image_generate', 'image_edit'],
  },
  {
    name: '项目 + 联网查资料：保留搜索工具和项目工具',
    q: '扫描项目结构，并联网查最新 Electron 官方文档',
    must: ['project_index', 'search_web'],
    mustNot: ['image_generate', 'image_edit'],
  },
  {
    name: '项目 + 视频转写：保留转写与视频工具',
    q: '项目里的视频需要转写并生成字幕',
    must: ['audio_transcribe', 'media_probe'],
    mustNot: ['image_generate'],
  },
  {
    name: '纯联网任务：保留搜索，不误加图片',
    q: '联网搜索 Electron 最新版本',
    must: ['search_web'],
    mustNot: ['image_generate', 'image_edit', 'video_generate'],
  },
];

for (const c of cases) {
  const names = agent.selectToolSchemas(settings, c.q, []).map(s => s.function.name);
  for (const n of c.must) assert.ok(names.includes(n), c.name + ' 应包含 ' + n + '；实际：' + names.join(','));
  for (const n of c.mustNot) assert.ok(!names.includes(n), c.name + ' 不应包含 ' + n + '；实际：' + names.join(','));
}

assert.strictEqual(intent.classify('项目结构，不要联网搜索').web, false);
assert.strictEqual(intent.classify('项目结构，不要联网搜索').localOnly, true);
assert.strictEqual(intent.classify('项目结构，并联网查官方文档').web, true);
assert.strictEqual(intent.classify('项目里的图片需要压缩').visual, true);
assert.strictEqual(intent.classify('给项目做演示视频').video, true);

console.log('scenario tests passed: ' + cases.length + ' cases');
