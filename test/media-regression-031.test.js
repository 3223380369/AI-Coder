'use strict';
const assert = require('assert');
const fs = require('fs');
const path = require('path');
const agent = require('../core/agent');
const image = require('../tools/image_generate');

const PROMPT = '请实际完成一项中文任务：生成两张中文信息图，主题是成都高新区亲子周末半日路线，第一张讲上午公园和书店，第二张讲中午餐厅和下午博物馆；然后合成一段一分钟的视频，并配一分钟中文旁白。';

(async () => {
  const intent = agent.hasMediaIntent(PROMPT, { imageMaxCount: 4, videoMaxDuration: 60 });
  assert.strictEqual(intent.image, true, '应识别信息图');
  assert.strictEqual(intent.video, true, '应识别视频');
  assert.strictEqual(intent.count, 2, '应识别两张');
  assert.strictEqual(intent.duration, 60, '一分钟必须识别为 60 秒，不能被旁白拖长');

  const narration = agent.mediaNarration(PROMPT, '');
  assert.ok(narration.includes('成都'), '旁白必须包含本轮主题城市');
  assert.ok(!narration.includes('深圳'), '旁白不能残留旧版深圳固定稿');
  assert.ok(narration.includes('公园') && narration.includes('博物馆'), '旁白应包含本轮两个时段的地点');

  // 真实前台会给每张图追加“；这是第1张中文信息图……”执行后缀。
  // 后缀里的“第1张”不能覆盖“第一张讲……”，否则两张都会退化成同一个“中文信息图”通用卡。
  const withSuffix = PROMPT + '；这是第1张中文信息图，标题清晰，要点分区，适合家长阅读';
  const parts = image._partTexts(withSuffix);
  assert.strictEqual(parts[1], '上午公园和书店', '第 1 张必须取到自己的上午计划');
  assert.strictEqual(parts[2], '中午餐厅和下午博物馆', '第 2 张必须取到自己的中午和下午计划');

  const ws = path.join(__dirname, '..', 'tmp', 'unit-media-regression-031');
  for (const i of [1, 2]) {
    const r = await image.run({
      prompt: PROMPT,
      out: 'out/信息图-' + i + '.png',
      width: 1024,
      height: 768,
      count: 1,
    }, { workspace: ws, settings: { imageInfoChartLocal: true } });
    assert.strictEqual(r.ok, true, '第 ' + i + ' 张信息图应生成成功');
    assert.strictEqual(r.local, true, '应走本地文字排版');
  }
  const f1 = fs.readFileSync(path.join(ws, 'out', '信息图-1.png'));
  const f2 = fs.readFileSync(path.join(ws, 'out', '信息图-2.png'));
  assert.ok(!f1.equals(f2), '两张信息图不能完全相同');
  assert.strictEqual(f1.readUInt32BE(16), 1024, '信息图宽度应为 1024');
  assert.strictEqual(f1.readUInt32BE(20), 768, '信息图高度应为 768');
  console.log('media regression 0.3.1 checks passed:', intent.duration + 's', f1.length, f2.length, narration.length + '字');
})().catch(e => { console.error(e); process.exit(1); });
