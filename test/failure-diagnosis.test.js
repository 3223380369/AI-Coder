'use strict';

// 失败归因接线：分类器算得对、收据能落盘、聊天链路真的接上了。
// 这里查的是「有没有用起来」，不是「分类器代码存在」——造好了不接线等于白造。
const fs = require('fs');
const os = require('os');
const path = require('path');
const assert = require('assert');

const root = path.join(__dirname, '..');
const read = (p) => fs.readFileSync(path.join(root, p), 'utf8');

const failureBank = require('../core/failure-bank');
const receipts = require('../core/tool-receipts');

// ---- 一、四类归因：分的是「改哪里能修好」，不是报错好不好看 ----
const rows = [
  { tool: 'run_command', ok: false, error: "'cp' 不是内部或外部命令，也不是可运行的程序" },
  { tool: 'run_command', ok: false, error: 'SyntaxError: 语法错误，意外的符号' },
  { tool: 'read_file', ok: false, error: '缺少文件名' },
  { tool: 'search_web', ok: true, output: '三条结果' },
];
const sum = failureBank.summarize(rows);
assert.strictEqual(sum.total, 4, '总数应包含成功的那条');
assert.strictEqual(sum.failures.length, 3, '只把失败的算进明细');
assert.strictEqual(sum.byKind.env, 1, '命令不存在应归环境');
assert.strictEqual(sum.byKind.model, 1, '语法错应归模型');
assert.strictEqual(sum.byKind.shell, 1, '缺参数应归壳');
for (const f of sum.failures) assert.ok(f.why, '每条失败都要有一句人话解释：' + f.tool);

// ---- 二、同一工具连续失败三次要被抓出来 ----
const streak = failureBank.summarize([
  { tool: 'run_command', ok: false, error: '超时' },
  { tool: 'run_command', ok: false, error: '超时' },
  { tool: 'run_command', ok: false, error: '超时' },
]);
assert.ok(streak.patterns.some(p => String(p.why).includes('连续失败')), '连续失败三次应记为结构性问题');

// ---- 三、收据要真的把归因落盘，能回读 ----
const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'diag-'));
receipts.configure(dir);
const rid = receipts.newRunId();
receipts.begin(rid, { model: '测试模型', text: '测试一句话' });
receipts.record(rid, { tool: 'run_command', ok: false, ms: 12, error: "'cp' 不是内部或外部命令" });
receipts.end(rid, {
  tools: 1, fails: 1, ms: 100,
  diagnosis: {
    failed: 1,
    byKind: { env: 1, model: 0, shell: 0, tool: 0 },
    patterns: [{ why: '同一个工具连续失败三次以上：run_command' }],
    note: '本轮 1 个动作没成功：1 个是环境里缺东西，该装工具或运行时',
  },
});
const got = receipts.read(rid);
assert.ok(got.tail, '收据要有收尾记录');
assert.strictEqual(got.tail.byKind.env, 1, '环境类失败数要落盘');
assert.strictEqual(got.tail.byKind.model, 0, '没出现的类别要补 0，不能缺字段');
assert.ok(String(got.tail.note).includes('该装工具'), '人话结论要落盘');
assert.strictEqual(got.tail.patterns.length, 1, '结构性问题要落盘');

// 没有归因的普通收尾，不能凭空多出归因字段
const rid2 = receipts.newRunId();
receipts.begin(rid2, { model: '测试模型', text: '一切正常' });
receipts.end(rid2, { tools: 2, fails: 0, ms: 50 });
const got2 = receipts.read(rid2);
assert.strictEqual(got2.tail.byKind, undefined, '全成功时不该写归因');
assert.strictEqual(got2.tail.note, undefined, '全成功时不该写结论');

// ---- 四、聊天链路真的接上了：不是文件存在，是被 require 和被传进事件 ----
const chat = read('main/ipc/chat.js');
assert.ok(chat.includes("require('../../core/failure-bank')"), '聊天链路要引入失败分类器');
assert.ok(chat.includes('function buildDiagnosis'), '要有把分类结论翻成人话的构造');
assert.ok(chat.includes('failureBank.summarize'), '要真的调用分类器');
assert.ok(/type:\s*'done'[\s\S]{0,400}?diagnosis/.test(chat), '成功收尾要把归因带给界面');
assert.ok(/type:\s*'error'[\s\S]{0,200}?diagnosis/.test(chat), '出错收尾也要把归因带给界面');
assert.ok(/receipts\.end\([\s\S]{0,200}?diagnosis/.test(chat), '收据收尾要带上归因');

// ---- 五、界面要能看见：两处渲染都要有 ----
const flow = read('renderer/modules/chat-flow.js');
const render = read('renderer/modules/chat-render.js');
const css = read('renderer/styles.css');
assert.ok(flow.includes('diag-chip'), '实时回话时要显示归因');
assert.ok(render.includes('diag-chip'), '回看历史时也要显示归因');
assert.ok(css.includes('.diag-chip'), '归因要有自己的样式');
assert.ok(render.includes('diagnosis: o.diagnosis'), '归因要存进消息记录，重开程序还在');

// 清理临时收据目录
try { fs.rmSync(dir, { recursive: true, force: true }); } catch (_) {}
receipts.configure('');

console.log('失败归因接线：四类判定、连续失败识别、收据落盘、聊天接线、界面渲染 全部通过');
