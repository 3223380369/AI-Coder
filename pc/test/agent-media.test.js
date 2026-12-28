'use strict';

const assert = require('assert');
const fs = require('fs');
const path = require('path');
const intent = require('../core/intent');
const { createMediaFlow } = require('../core/agent-media');

(async () => {
  let called = null;
  const flow = createMediaFlow({
    execTool: async (tool, ctx) => {
      called = { tool, ctx };
      return { ok: true, files: ['out/图片-1.png'], output: '已生成', local: true };
    },
    media: { probe: async () => null },
    intent,
    fs,
    path,
  });

  assert.strictEqual(flow.mediaCount('两张图'), 2);
  assert.strictEqual(flow.hasMediaIntent('画一只猫').image, true);

  const result = await flow.autoCompleteMedia({
    userText: '画一只猫',
    answer: '',
    usedNames: new Set(),
    workspace: 'D:/codeagent/tmp/media-test',
    settings: { imageMaxCount: 1 },
    base: '',
    complete: async () => '',
    signal: null,
    onTool: () => {},
    imageResult: { files: [] },
  });

  assert.strictEqual(called.tool.tool, 'image_generate', '应实际调用图片生成工具');
  assert.ok(String(called.tool.prompt).includes('画一只猫'), '提示词应保留用户原话');
  assert.strictEqual(result.count, 1);
  assert.deepStrictEqual(result.additions, ['图片1：out/图片-1.png']);
  console.log('agent media checks passed');
})().catch(err => {
  console.error(err);
  process.exit(1);
});
