'use strict';

const assert = require('assert');
const fs = require('fs');
const os = require('os');
const path = require('path');
const http = require('http');
const agent = require('../core/agent');
const store = require('../core/store');

const lt = String.fromCharCode(60);
const gt = String.fromCharCode(62);
const q = String.fromCharCode(47);

function el(open, body) {
  return lt + open + gt + body + lt + q + open.split('=')[0] + gt;
}

// Qwen3 / Qwen3.5 的 Jinja 模板：函数名 + parameter 标签。
{
  const raw = '<tool_call>' + el('function=read_file', el('parameter=path', 'src/a.js') + el('parameter=offset', '2')) + '</tool_call>';
  const r = agent.findTool(raw);
  assert.ok(r, 'Qwen3 函数调用未解析');
  assert.strictEqual(r.tool.tool, 'read_file');
  assert.strictEqual(r.tool.path, 'src/a.js');
  assert.strictEqual(r.tool.offset, 2);
}

// LFM2 标签式调用。
{
  const raw = '<|tool_call_start|>[read_file(path="src/b.js", offset=3)]<|tool_call_end|>';
  const r = agent.findTool(raw);
  assert.ok(r, 'LFM2 标签调用未解析');
  assert.strictEqual(r.tool.tool, 'read_file');
  assert.strictEqual(r.tool.path, 'src/b.js');
  assert.strictEqual(r.tool.offset, 3);
}

// 漏掉特殊 token 的裸 Pythonic 调用只接受已知工具，避免吞正文。
{
  const raw = '先看一下\n[read_file(path="src/c.js")]\n再继续';
  const r = agent.findTool(raw);
  assert.ok(r, '裸 Pythonic 调用未解析');
  assert.strictEqual(r.tool.tool, 'read_file');
  assert.strictEqual(r.tool.path, 'src/c.js');

  const prose = '示例：[Note(hello)] 只是说明文字';
  assert.strictEqual(agent.findTool(prose), null, '未知工具的裸调用不应被当成工具');
}

// 分页必须给下一页 offset，且最后一页不再给页脚。
{
  const text = Array.from({ length: 10 }, (_, i) => 'line-' + (i + 1)).join('\n');
  const first = agent.paginateText(text, 1, 30);
  assert.ok(first.next > 1, '第一页应给出下一页 offset');
  assert.ok(first.output.indexOf('offset=' + first.next) !== -1, '缺少分页页脚');
  const last = agent.paginateText(text, 9, 1000);
  assert.strictEqual(last.next, 0, '最后一页不应再给 offset');
  assert.strictEqual(last.output, 'line-9\nline-10');
}

// 流式输出时工具块与半截标记不能出现在前台。
{
  const open = String.fromCharCode(60) + 'tool_call>';
  const close = String.fromCharCode(60) + '/tool_call>';
  const paramOpen = String.fromCharCode(60) + 'parameter=path>';
  const paramClose = String.fromCharCode(60) + '/parameter>';
  let full = '';
  const chunks = ['先看看\n' + String.fromCharCode(60) + 'tool', '_call>' + paramOpen + 'src/d.js' + paramClose, close + '\n再看'];
  for (const c of chunks) {
    full += c;
    const visible = agent.visibleStreamText(full);
    assert.ok(visible.indexOf('tool_call') === -1, '半截标记泄漏：' + visible);
    assert.ok(visible.indexOf('src/d.js') === -1, '工具参数泄漏：' + visible);
  }
  assert.ok(agent.visibleStreamText(full).indexOf('再看') !== -1, '工具块后的正文应保留');
}

// “改文件”简写块属于内部写法，流式输出里不能露出来。
{
  let full = '先说一句\n';
  const chunks = ['<<WRI', 'TE:notes.md>>\n原始内容\n新增一行\n<<END', '>>\n已改完'];
  for (const c of chunks) {
    full += c;
    const visible = agent.visibleStreamText(full);
    assert.ok(visible.indexOf('WRITE') === -1, '简写标记泄漏：' + visible);
    assert.ok(visible.indexOf('新增一行') === -1, '文件内容泄漏：' + visible);
  }
  const done = agent.visibleStreamText(full);
  assert.ok(done.indexOf('已改完') !== -1, '简写块后的正文应保留');
}

(async () => {
  // 走真实 execTool 分支验证 read_file 分页，不只测纯函数。
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'aicoder-readpage-'));
  store.init({ getPath: () => path.join(root, 'data') });
  store.saveSettings({ readCapMb: 0, readPageChars: 120 });
  const ws = path.join(root, 'ws');
  fs.mkdirSync(ws, { recursive: true });
  store.writeFile('big.txt', Array.from({ length: 20 }, (_, i) => 'row-' + (i + 1) + ' ' + 'x'.repeat(20)).join('\n'), ws);
  const r = await agent.execTool(
    { tool: 'read_file', path: 'big.txt', offset: 2 },
    { workspace: ws, settings: { readCapMb: 0, readPageChars: 120, toolOutputCap: 0, writeCapMb: 2, listCap: 300, codeTimeoutSec: 120, allowCodeExec: false } }
  );
  assert.strictEqual(r.ok, true, r.output);
  assert.ok(/offset=/.test(r.output), '真实 read_file 未给出续读 offset');
  assert.ok(!/row-1 /.test(r.output), '应从容器的 offset=2 开始读');

  // 文本工具块一闭合就收流：不能等模型把剩余预算吐完。
  const sse = http.createServer((req, res) => {
    res.writeHead(200, { 'Content-Type': 'text/event-stream', 'Cache-Control': 'no-cache' });
    const block = el('tool_call', el('function=read_file', el('parameter=path', 'package.json') + el('parameter=offset', '2')));
    res.write('data: ' + JSON.stringify({ choices: [{ delta: { content: block } }] }) + '\n\n');
    const timer = setInterval(() => {
      try { res.write('data: ' + JSON.stringify({ choices: [{ delta: { content: 'x'.repeat(40) } }] }) + '\n\n'); } catch (_) {}
    }, 50);
    req.on('close', () => clearInterval(timer));
  });
  await new Promise(resolve => sse.listen(0, '127.0.0.1', resolve));
  const ssePort = sse.address().port;
  const started = Date.now();
  const streamed = await agent.streamChat({
    base: 'http://127.0.0.1:' + ssePort,
    messages: [{ role: 'user', content: 'test' }],
    settings: { temperature: 0, topP: 1, topK: 40, repeatPenalty: 1, ctx: 16384, deepThinking: false },
    onDelta: () => {},
  });
  const elapsed = Date.now() - started;
  assert.ok(elapsed < 2000, '完整工具块闭合后应立刻收流，实际 ' + elapsed + 'ms');
  assert.ok(/read_file/.test(streamed.text), '收到的工具块不应丢失');
  sse.closeAllConnections();
  await new Promise(resolve => sse.close(resolve));

  console.log('tool parse checks passed: qwen3 + lfm2 + bare pythonic + read pagination + stream hide + execTool read + early tool stop');
})().catch(e => { console.error(e); process.exit(1); });
