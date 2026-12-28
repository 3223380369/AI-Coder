'use strict';
// 回归：模型在原生 tool_calls 前带了正文导语时，智能体必须继续跑后续工具轮，
// 不能把导语当成最终答案提前结束（真实长任务会因此在第一步后停住）。
const assert = require('assert');
const fs = require('fs');
const http = require('http');
const os = require('os');
const path = require('path');
const agent = require('../core/agent');

// “不要编造命令结果”是质量要求，不是“只返回工具原始输出”；误判会让长任务在第一次工具后停住。
assert.strictEqual(agent.wantsRawToolResult('不要编造命令结果，必须真实调用工具'), false);
assert.strictEqual(agent.wantsRawToolResult('只要工具结果，不要解释'), true);
assert.strictEqual(agent.wantsRawToolResult('把原文贴出来'), true);
assert.strictEqual(agent.wantsRawToolResult('真实长任务：修改 src/math.js 并跑测试'), false);
assert.strictEqual(agent.looksLikeSimpleChat('用两句话说明二分查找是什么。'), true);
assert.strictEqual(agent.looksLikeSimpleChat('什么是闭包？'), true);
assert.strictEqual(agent.looksLikeSimpleChat('请解释一下这个报错。'), false, '带“报错”的请求仍应走工具/代码链路');
assert.strictEqual(agent.looksLikeSimpleChat('把 src/math.js 里的 add 改成减法。'), false);

function sse(res, chunk) {
  res.write('data: ' + JSON.stringify(chunk) + '\n\n');
}

(async () => {
  const ws = fs.mkdtempSync(path.join(os.tmpdir(), 'aicoder-toolloop-'));
  fs.writeFileSync(path.join(ws, 'a.txt'), 'hello\n', 'utf8');
  let requests = 0;

  const srv = http.createServer((req, res) => {
    req.resume();
    req.on('end', () => {
      requests++;
      res.writeHead(200, { 'Content-Type': 'text/event-stream', 'Cache-Control': 'no-cache' });
      if (requests === 1) {
        sse(res, { choices: [{ delta: { content: '我先看一下目录，然后继续。' } }] });
        sse(res, { choices: [{ delta: { tool_calls: [{ index: 0, id: 'c1', type: 'function', function: { name: 'list_dir', arguments: '{"path":"."}' } }] } }] });
        sse(res, { choices: [{ delta: {}, finish_reason: 'tool_calls' }] });
      } else {
        sse(res, { choices: [{ delta: { content: '目录已确认，任务完成。' }, finish_reason: 'stop' }] });
      }
      res.write('data: [DONE]\n\n');
      res.end();
    });
  });
  await new Promise(resolve => srv.listen(0, '127.0.0.1', resolve));
  const base = 'http://127.0.0.1:' + srv.address().port;

  const settings = {
    systemPrompt: '你是测试助手。',
    ctx: 16384, temperature: 0, topP: 1, topK: 40, repeatPenalty: 1,
    deepThinking: false, maxTokens: 512, minAnswerTokens: 64,
    agentSteps: 5, toolFailLimit: 3, toolSchemaLimit: 6, toolOutputCap: 8000,
    allowCodeExec: true, taskLedgerEnabled: false, writeCapMb: 2, readCapMb: 32,
    listCap: 300, testTimeoutSec: 60,
  };

  try {
    const result = await agent.runTurn({
      base,
      settings,
      history: [],
      userText: '请检查项目目录并继续完成任务，不能只给过程说明。',
      workspace: ws,
      onTool: () => {},
    });
    assert.strictEqual(requests, 2, '带正文导语的原生 tool_calls 之后必须再请求模型，实际请求数 ' + requests);
    assert.strictEqual(result.tools, 1, '应真实执行一次 list_dir');
    assert.ok(/任务完成/.test(result.answer), '最终答案应来自工具执行后的第二轮，实际：' + result.answer);
    assert.ok(!/我先看一下目录/.test(result.answer), '不能把工具调用前的导语当成最终答案');
  } finally {
    srv.closeAllConnections();
    await new Promise(resolve => srv.close(resolve));
    fs.rmSync(ws, { recursive: true, force: true });
  }
  console.log('agent tool loop PASS: content + native tool_calls continues');
})().catch(e => { console.error(e); process.exit(1); });
