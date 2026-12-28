'use strict';

// 看图工具：智能体要能主动看磁盘上的截图和照片。
// 这里只核对工具契约（名字、参数、中文失败提示、路由可达），真看图的耗时测试放在本地探针里做，不进单测。
const assert = require('assert');
const fs = require('fs');
const os = require('os');
const path = require('path');
const tool = require('../tools/image_understand');
const toolbox = require('../core/toolbox');
const catalog = require('../core/tool-catalog');

(async () => {
  // 1. 基本契约
  assert.strictEqual(tool.name, 'image_understand');
  assert.ok(String(tool.description).indexOf('看') >= 0, '说明里要能看出是看图');
  const props = (tool.parameters || {}).properties || {};
  assert.ok(props.path, '必须有 path 参数');

  const ws = fs.mkdtempSync(path.join(os.tmpdir(), 'iu-'));
  const ctx = { workspace: ws, settings: { visionModel: 'x.gguf' } };

  // 2. 不存在要中文说明，不能抛英文
  let r = await tool.run({ path: '没有这张.jpg' }, ctx);
  assert.strictEqual(r.ok, false);
  assert.ok(/图片不存在/.test(r.output), r.output);

  // 3. 格式不支持要说清支持哪些
  const txt = path.join(ws, 'a.txt');
  fs.writeFileSync(txt, 'hello');
  r = await tool.run({ path: 'a.txt' }, ctx);
  assert.strictEqual(r.ok, false);
  assert.ok(/png/.test(r.output) && /看不了/.test(r.output), r.output);

  // 4. 越界路径不能当成“工作区外可读”，必须是真实存在的绝对路径
  r = await tool.run({ path: 'C:\\definitely\\not\\here.png' }, ctx);
  assert.strictEqual(r.ok, false);

  // 5. 没配视觉模型也没有辅助多模态时，要说清楚去哪儿配
  const png = path.join(ws, 'x.png');
  fs.writeFileSync(png, Buffer.from('89504e470d0a1a0a', 'hex'));
  r = await tool.run({ path: 'x.png' }, { workspace: ws, settings: {} });
  assert.strictEqual(r.ok, false);
  assert.ok(/设置/.test(r.output) && /视觉模型/.test(r.output), r.output);

  // 6. 工具箱能自动加载到它
  const names = toolbox.all().map(t => t.name);
  assert.ok(names.indexOf('image_understand') >= 0, '工具箱里应该有看图');

  // 7. 问“这张图里写了什么”要能路由到看图工具
  const picked = catalog.routeTools ? catalog.routeTools('这张截图里写了什么字') : null;
  if (Array.isArray(picked)) assert.ok(picked.indexOf('image_understand') >= 0, '看图意图应命中看图工具：' + picked.join(','));

  fs.rmSync(ws, { recursive: true, force: true });
  console.log('通过  image-understand.test.js');
})().catch(e => { console.error('失败  image-understand.test.js\n' + (e && e.stack || e)); process.exit(1); });
