'use strict';

// 目标机器不设性能上限时，项目里所有“非必要”的上限都必须能被用户改掉。
// 这份测试守住两件事：默认值就是“不限/不截断”，以及设置真的被读到（不是摆设）。

const assert = require('assert');
const fs = require('fs');
const os = require('os');
const path = require('path');

const schema = require('../core/settings-schema');
const aux = require('../core/auxmodel');
const media = require('../core/agent-media');
const research = require('../core/research');
const orchestrator = require('../core/orchestrator');

const defaults = typeof schema.DEFAULTS === 'object' && schema.DEFAULTS
  ? schema.DEFAULTS
  : (typeof schema.defaultSettings === 'function' ? schema.defaultSettings() : {});

// 1. 设置项存在，且默认就是“不限”
const unlimitedKeys = [
  'p0SubMaxTokens', 'mediaPromptChars', 'researchDigestChars', 'researchDigestLines',
  'researchDocsChars', 'researchCandidates', 'researchTries', 'auxMaxTokens',
];
for (const k of unlimitedKeys) {
  assert.ok(Object.prototype.hasOwnProperty.call(defaults, k), '设置里缺少 ' + k);
  assert.strictEqual(Number(defaults[k]), 0, k + ' 默认应为 0（不限）');
}
assert.ok(Object.prototype.hasOwnProperty.call(defaults, 'p0MaxRounds'), '设置里缺少 p0MaxRounds');
assert.ok(Object.prototype.hasOwnProperty.call(defaults, 'p0FileLimit'), '设置里缺少 p0FileLimit');
assert.strictEqual(Number(defaults.p0MaxRounds), 0, 'p0MaxRounds 默认应为 0（不限轮数）');
assert.strictEqual(Number(defaults.p0FileLimit), 0, 'p0FileLimit 默认应为 0（全部候选文件）');

// 2. 媒体提示词：0 不截断，正数按设置截断
const longText = '画一张'.repeat(400);
assert.strictEqual(media.promptText({ mediaPromptChars: 0 }, longText), longText, '0 时不能截断提示词');
assert.strictEqual(media.promptText({ mediaPromptChars: 50 }, longText).length, 50, '填了上限要按上限截断');
assert.strictEqual(media.promptText({}, longText), longText, '没有这项设置时同样不截断');

// 3. 研究环节的截断助手
assert.strictEqual(research.capOf({ researchTries: 0 }, 'researchTries'), 0);
assert.strictEqual(research.capOf({ researchTries: 30 }, 'researchTries'), 30);
assert.strictEqual(research.capText('一二三四五', 0), '一二三四五');
assert.strictEqual(research.capText('一二三四五', 2), '一二');

// 4. 辅助模型预算：角色槽 > 全局设置；全局 0 或负数都是不限
assert.strictEqual(aux.roleMaxTokens({ auxMaxTokens: 0 }, 'translate', 700), -1);
assert.strictEqual(aux.roleMaxTokens({ auxMaxTokens: -1 }, 'translate', 700), -1);
assert.strictEqual(aux.roleMaxTokens({ auxMaxTokens: 4096 }, 'translate', 700), 4096);
assert.strictEqual(aux.roleMaxTokens({ auxMaxTokens: 4096, translateMaxTokens: 2000 }, 'translate', 700), 2000);
assert.strictEqual(aux.roleMaxTokens({ auxMaxTokens: 0, translateMaxTokens: 0 }, 'translate', 700), -1);

// 5. 长任务候选文件数：0 = 全部候选，不再是死值 6
const ws = fs.mkdtempSync(path.join(os.tmpdir(), 'limits-dyn-'));
try {
  for (let i = 0; i < 20; i++) {
    fs.writeFileSync(path.join(ws, 'mod' + i + '.js'), '// 模块 ' + i + '\nfunction f' + i + '() { return ' + i + '; }\n');
  }
  const all = orchestrator.selectFiles(ws, '模块 函数', 0);
  assert.ok(all.length > 6, '0 时应返回全部候选，实际只有 ' + all.length + ' 个');
  const capped = orchestrator.selectFiles(ws, '模块 函数', 3);
  assert.strictEqual(capped.length, 3, '填了 3 就只应给 3 个');
} finally {
  try { fs.rmSync(ws, { recursive: true, force: true }); } catch (_) {}
}

// 6. 静态回归：旧写死值不能再回来
const read = f => fs.readFileSync(path.join(__dirname, '..', f), 'utf8');
const orch = read('core/orchestrator.js');
assert.ok(!/Math\.min\(900/.test(orch), '长任务子任务 900 字上限应已移除');
assert.ok(!/Math\.min\(4,\s*Number\(settings\.p0MaxRounds\)/.test(orch), '长任务 4 轮封顶应已移除');
assert.ok(!/p0FileLimit\s*\|\|\s*6/.test(orch), '候选文件 6 个的死值应已移除');

const am = read('core/agent-media.js');
assert.ok(!/slice\(0,\s*880\)/.test(am), '图片提示词 880 截断应已移除');
assert.ok(!/slice\(0,\s*1200\)/.test(am), '音乐提示词 1200 截断应已移除');
assert.ok(!/slice\(0,\s*700\)/.test(am), '视频提示词 700 截断应已移除');

const rs = read('core/research.js');
assert.ok(!/slice\(0,\s*26\)/.test(rs), '探测 26 次上限应已移除');
assert.ok(!/slice\(0,\s*1150\)/.test(rs), '摘录 1150 字截断应已移除');
assert.ok(!/slice\(0,\s*9000\)/.test(rs), '文档正文 9000 字截断应已移除');
assert.ok(!/gathered\.slice\(0,\s*12\)/.test(rs), '候选 12 条上限应已移除');

// 7. 界面必须有对应输入，否则用户改不到
const panel = read('renderer/panels/settings-runtime.html');
for (const id of ['setP0MaxRounds', 'setP0FileLimit', 'setP0SubMaxTokens', 'setMediaPromptChars',
  'setResearchCandidates', 'setResearchDigestChars', 'setResearchDocsChars', 'setResearchTries', 'setAuxMaxTokens']) {
  assert.ok(panel.includes(id), '设置界面缺少 ' + id);
}
const form = read('renderer/modules/settings-form.js');
for (const id of ['setP0MaxRounds', 'setP0FileLimit', 'setMediaPromptChars', 'setAuxMaxTokens']) {
  const hits = (form.match(new RegExp("'#" + id + "'", 'g')) || []).length;
  assert.ok(hits >= 2, id + ' 必须在界面回填和保存两处都出现，实际 ' + hits + ' 次');
}

console.log('limits-dynamic: 全部通过');
