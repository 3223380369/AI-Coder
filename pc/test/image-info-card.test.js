'use strict';
const assert = require('assert');
const fs = require('fs');
const path = require('path');
const tool = require('../tools/image_generate');
const { DEFAULTS } = require('../core/settings-schema');
assert.strictEqual(DEFAULTS.imageInfoChartLocal, true, '中文信息图本地排版应默认开启');

(async () => {
  const ws = path.join(__dirname, '..', 'tmp', 'unit-info-card');
  const r = await tool.run({
    prompt: '主题是深圳南山区亲子周末攻略；第1张中文信息图，标题清晰，要点分区，适合家长阅读',
    out: 'out/信息图-1.png', width: 1024, height: 768,
  }, { workspace: ws, settings: { imageEngine: 'auto', imageFallback: true } });
  assert.strictEqual(r.ok, true, '信息图应生成成功');
  assert.strictEqual(r.local, true, '中文信息图应走本地文字排版');
  const file = path.join(ws, r.files[0]);
  assert.ok(fs.existsSync(file), '信息图文件应真实存在');
  assert.ok(fs.statSync(file).size > 10000, '信息图不应是空文件');
  console.log('image info card checks passed');
})().catch(e => { console.error(e); process.exit(1); });
