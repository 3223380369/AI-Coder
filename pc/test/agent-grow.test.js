'use strict';
// 回归：超长用户消息必须在被 fitMessages 截断之前先触发自动扩窗。
// 旧实现先在 runTurn 开头 fitMessages，把消息截成窗口的 45%，主循环再判断 contextNeeded
// 时已经“不需要扩窗”，自动扩窗永远不触发，只会静默截断用户输入。
const assert = require('assert');
const fs = require('fs');
const http = require('http');
const os = require('os');
const path = require('path');
const agent = require('../core/agent');

function sse(res, chunk) {
  res.write('data: ' + JSON.stringify(chunk) + '\n\n');
}

(async () => {
  const ws = fs.mkdtempSync(path.join(os.tmpdir(), 'aicoder-grow-'));
  let got = null;
  const srv = http.createServer((req, res) => {
    let body = '';
    req.on('data', c => { body += c; });
    req.on('end', () => {
      try { got = JSON.parse(body); } catch (_) { got = null; }
      res.writeHead(200, { 'Content-Type': 'text/event-stream', 'Cache-Control': 'no-cache' });
      sse(res, { choices: [{ delta: { content: '收到' }, finish_reason: 'stop' }] });
      res.write('data: [DONE]\n\n');
      res.end();
    });
  });
  await new Promise(resolve => srv.listen(0, '127.0.0.1', resolve));
  const base = 'http://127.0.0.1:' + srv.address().port;

  const settings = {
    systemPrompt: '你是测试助手。',
    ctx: 2048, temperature: 0, topP: 1, topK: 40, repeatPenalty: 1,
    deepThinking: false, maxTokens: 64, minAnswerTokens: 16,
    agentSteps: 1, toolFailLimit: 3, toolSchemaLimit: 6, toolOutputCap: 8000,
    allowCodeExec: false, taskLedgerEnabled: false, writeCapMb: 2, readCapMb: 32,
    listCap: 300, testTimeoutSec: 60,
    promptReserve: 100, contextFill: 0.9, singleMessageRatio: 0.45,
  };

  const longText = '这是一段需要完整保留的中文长材料。'.repeat(400) + '\n请只回复：收到';
  assert.ok(longText.length > 5000, '测试材料必须明显超过 2048 窗口');

  let grown = 0;
  let ctx = 2048;
  try {
    const r = await agent.runTurn({
      base,
      settings,
      workspace: ws,
      userText: longText,
      contextWindow: () => ctx,
      contextNeeded: () => ctx < 16384,
      growContext: async () => { grown++; ctx = 16384; return { ok: true, from: 2048, to: 16384 }; },
      signal: new AbortController().signal,
    });
    assert.strictEqual(grown, 1, '超长消息应先触发一次自动扩窗');
    assert.ok(got && Array.isArray(got.messages), '必须真的发出请求');
    const user = got.messages.filter(m => m.role === 'user').pop();
    assert.ok(user && String(user.content).length >= longText.length - 8, '扩窗后不得再把用户长消息截断');
    assert.ok(String(r.answer || '').includes('收到'), '扩窗后仍应正常返回回答');
  } finally {
    srv.close();
    fs.rmSync(ws, { recursive: true, force: true });
  }
  console.log('agent-grow: ok');
})().catch(e => { console.error(e); process.exit(1); });


