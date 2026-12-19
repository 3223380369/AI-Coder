'use strict';

const assert = require('assert');
const http = require('http');
const agent = require('../core/agent');

(async () => {
  let calls = 0;
  const server = http.createServer((req, res) => {
    calls++;
    req.resume();
    req.on('end', () => {
      const content = calls === 1 ? '' : '重试后的真实回答';
      res.writeHead(200, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify({ choices: [{ message: { content } }] }));
    });
  });
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  const port = server.address().port;
  try {
    const out = await agent.complete('http://127.0.0.1:' + port, [
      { role: 'user', content: '测试空回答重试' },
    ], { minAnswerTokens: 16, maxTokens: 32, temperature: 0, topP: 0.9, topK: 40, repeatPenalty: 1 });
    assert.strictEqual(out, '重试后的真实回答', '空回答必须触发重试，不能因 cfg 未定义直接抛错');
    assert.strictEqual(calls, 2, '应请求两次：首次为空、第二次重试');
  } finally {
    await new Promise((resolve) => server.close(resolve));
  }
  console.log('agent-complete-retry PASS');
})().catch(e => { console.error(e); process.exit(1); });
