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
  {
    name: '项目内视频转写：保留代码工具与转写',
    q: '项目里的 video.mp4 需要转写并生成字幕，最后保存到项目',
    must: ['read_file', 'write_file', 'audio_transcribe'],
    mustNot: ['image_generate', 'search_web'],
  },
];

for (const c of cases) {
  const names = agent.selectToolSchemas(settings, c.q, []).map(s => s.function.name);
  for (const n of c.must) assert.ok(names.includes(n), c.name + ' 应包含 ' + n + '；实际：' + names.join(','));
  for (const n of c.mustNot) assert.ok(!names.includes(n), c.name + ' 不应包含 ' + n + '；实际：' + names.join(','));
}

// 用户把扩展工具上限设为 0（全部开放）时，场景隔离仍必须生效。
const allExtraNames = agent.selectToolSchemas({ toolSchemaLimit: 0 }, '扫描当前工作区项目结构，不联网，不要生图', []).map(s => s.function.name);
assert.ok(allExtraNames.includes('project_index'));
assert.ok(!allExtraNames.includes('image_generate'));
assert.ok(!allExtraNames.includes('search_web'));
assert.ok(!allExtraNames.includes('video_generate'));

assert.strictEqual(intent.classify('项目结构，不要联网搜索').web, false);
assert.strictEqual(intent.classify('项目结构，不要联网搜索').localOnly, true);
assert.strictEqual(intent.classify('项目结构，并联网查官方文档').web, true);
assert.strictEqual(intent.classify('项目里的图片需要压缩').visual, true);
assert.strictEqual(intent.classify('给项目做演示视频').video, true);
assert.strictEqual(
  intent.extractWebQuery('扫描 pc/core 项目结构，并联网查 Electron 最新稳定版本，不改文件'),
  'Electron 最新稳定版本'
);
assert.strictEqual(
  intent.extractWebQuery('在项目里实现登录，需要查最新官方 API 文档和开源实现'),
  '最新官方 API 文档和开源实现'
);

// 回归护栏：system prompt 自己写着“图片/视频/联网”，不能让它影响本轮意图判断。
const systemHistory = [{ role: 'system', content: agent.TOOL_PROMPT }];
const pureWithSystem = agent.selectToolSchemas(settings, '扫描当前工作区项目结构，不联网，不要生图', systemHistory).map(s => s.function.name);
assert.ok(pureWithSystem.includes('project_index'));
assert.ok(!pureWithSystem.includes('image_generate'));
assert.ok(!pureWithSystem.includes('search_web'));
assert.ok(!pureWithSystem.includes('video_generate'));

// 上一轮生成过图片，不应该让下一轮纯项目扫描继承图片工具。
const imageHistory = [{ role: 'assistant', content: '已经生成一张封面图并保存到 assets/cover.png' }];
const pureAfterImage = agent.selectToolSchemas(settings, '扫描当前工作区项目结构，不要生图，不联网', imageHistory).map(s => s.function.name);
assert.ok(pureAfterImage.includes('project_index'));
assert.ok(!pureAfterImage.includes('image_generate'));
assert.ok(!pureAfterImage.includes('image_edit'));

console.log('scenario tests passed: ' + cases.length + ' cases');
