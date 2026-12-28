'use strict';

// 工具收据：一次请求一个 runId，记录每个工具的耗时/成败/输出规模，可按请求回放。
const assert = require('assert');
const fs = require('fs');
const os = require('os');
const path = require('path');

const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'receipts-'));
const receipts = require('../core/tool-receipts');
receipts.configure(dir);

// 1. runId 形状：日期前缀 + 随机尾，能被 fileFor 解析到当天文件
const id = receipts.newRunId();
assert.ok(/^r\d{14}-[0-9a-f]{6}$/.test(id), 'runId 格式不对：' + id);
assert.ok(receipts.fileFor(id).endsWith(path.basename(receipts.fileFor(id))) && /\.jsonl$/.test(receipts.fileFor(id)));

// 2. 一次请求：两个工具，一成一败，能查出耗时与最慢
receipts.begin(id, { workspace: 'D:/demo', mode: 'agent', model: 'qwen', text: '写一个文件' });
receipts.record(id, { tool: 'write_file', ok: true, ms: 120, args: { path: 'a.txt', content: 'x' }, output: '已写入' });
receipts.record(id, { tool: 'run_command', ok: false, ms: 800, args: { command: 'npm test' }, output: '失败了' });
receipts.end(id, { tools: 2, fails: 1, ms: 950 });

const one = receipts.read(id);
assert.strictEqual(one.tools.length, 2, '应收录 2 次工具调用');
assert.strictEqual(one.fails, 1, '失败数应为 1');
assert.strictEqual(one.totalMs, 920, '工具耗时合计应为 120+800');
// 请求整体耗时（含模型思考）必须和工具耗时分开：工具很快但模型思考很慢是常态，不能显示成“共 3 毫秒”
assert.strictEqual(one.wallMs, 950, '请求整体耗时取收尾记录');
assert.strictEqual(one.toolsMs, 920, '工具合计与整体耗时是两个数');
assert.ok(one.slowest && one.slowest.tool === 'run_command', '最慢工具应为 run_command');
assert.strictEqual(one.head.workspace, 'D:/demo');
assert.strictEqual(one.tail.fails, 1);
assert.ok(/^[0-9a-f]{12}:\d+$/.test(one.tools[0].args), '参数只存指纹不存原文');

// 3. 最近请求：按 runId 去重、最新在前、limit 生效
const id2 = receipts.newRunId();
receipts.begin(id2, { workspace: 'D:/demo2', text: '第二个请求' });
receipts.record(id2, { tool: 'list_dir', ok: true, ms: 30, args: {} });
receipts.end(id2, { tools: 1, fails: 0, ms: 30 });

const recent = receipts.recent(5);
assert.strictEqual(recent.length, 2, '应有 2 个请求');
assert.strictEqual(recent[0].runId, id2, '最新的排最前');
assert.strictEqual(recent[0].tools, 1);
assert.strictEqual(recent[0].wallMs, 30, '列表里也要带整体耗时');
assert.strictEqual(recent[0].toolsMs, 30);
assert.strictEqual(receipts.recent(1).length, 1, 'limit 必须生效');

// 4. 没有 runId 时不写任何文件（模型没启动、直接调用等场景不该污染收据）
const before = fs.readdirSync(dir).length;
receipts.begin('', {});
receipts.record('', { tool: 'x' });
receipts.end('', {});
assert.strictEqual(fs.readdirSync(dir).length, before, '空 runId 不应产生文件');

// 5. 退出码单独成列：跑过命令的记退出码，纯内部工具不写 0 冒充成功
const id3 = receipts.newRunId();
receipts.begin(id3, { workspace: 'D:/demo3', text: '跑命令' });
receipts.record(id3, { tool: 'run_code', ok: false, ms: 500, args: { code: 'x' }, output: '报错', exit: 2 });
receipts.record(id3, { tool: 'run_code', ok: true, ms: 400, args: { code: 'y' }, output: '好', exit: 0 });
receipts.record(id3, { tool: 'write_file', ok: true, ms: 10, args: { path: 'a.txt' }, output: '已写入' });
receipts.end(id3, { tools: 3, fails: 1, ms: 910 });
const three = receipts.read(id3);
assert.strictEqual(three.tools[0].exit, 2, '非 0 退出码要原样记下');
assert.strictEqual(three.tools[1].exit, 0, '成功命令的退出码是 0，不能丢');
assert.ok(!('exit' in three.tools[2]), '没跑命令的工具不应出现退出码字段');

// 6. 清理只保留最近 N 天
fs.writeFileSync(path.join(dir, '2020-01-01.jsonl'), '{"runId":"rold","kind":"run","at":"2020-01-01T00:00:00.000Z"}\n');
const removed = receipts.prune(3);
assert.ok(removed >= 1, '旧收据应被清掉');
assert.ok(!fs.existsSync(path.join(dir, '2020-01-01.jsonl')));

fs.rmSync(dir, { recursive: true, force: true });
console.log('tool-receipts PASS：按请求记录工具耗时/成败/输出规模，可回放、可清理');
