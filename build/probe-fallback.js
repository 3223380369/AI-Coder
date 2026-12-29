const http = require('http');
const fs = require('fs');
const path = require('path');

const ws = 'D:/codeagent/build/fallback-ws';
fs.rmSync(ws, { recursive: true, force: true });
fs.mkdirSync(ws, { recursive: true });
fs.writeFileSync(path.join(ws, '大文件.txt'), '第一行内容\n'.repeat(200));

let call = 0;
function sse(res, obj) {
  res.write('data: ' + JSON.stringify(obj) + '\n\n');
}
const server = http.createServer((req, res) => {
  let body = '';
  req.on('data', d => body += d);
  req.on('end', () => {
    res.writeHead(200, { 'Content-Type': 'text/event-stream' });
    call++;
    if (call === 1) {
      // 第一次：模型不直接回答，先调一次“看目录”工具
      sse(res, { choices: [{ index: 0, delta: { role: 'assistant', tool_calls: [{ index: 0, id: 'call1', type: 'function', function: { name: 'read_file', arguments: '{"path":"大文件.txt"}' } }] }, finish_reason: null }] });
      sse(res, { choices: [{ index: 0, delta: {}, finish_reason: 'tool_calls' }] });
      res.write('data: [DONE]\n\n');
      res.end();
      return;
    }
    // 第二次：模型啥也不说（空回答），逼程序走兜底
    sse(res, { choices: [{ index: 0, delta: { role: 'assistant', content: '' }, finish_reason: null }] });
    sse(res, { choices: [{ index: 0, delta: {}, finish_reason: 'stop' }] });
    sse(res, { choices: [], usage: { prompt_tokens: 10, completion_tokens: 2, total_tokens: 12 } });
    res.write('data: [DONE]\n\n');
    res.end();
  });
});

server.listen(18777, '127.0.0.1', async () => {
  const agent = require('D:/codeagent/pc/core/agent.js');
  const store = require('D:/codeagent/pc/core/store.js');
  const base = 'http://127.0.0.1:18777/v1';
  const run = async (cap) => {
    call = 0;
    const out = [];
    const settings = Object.assign({}, store.getSettingsPlain ? store.getSettingsPlain() : store.getSettings(), {
      allowCodeExec: false, toolFallbackChars: cap, maxTokens: 512,
    });
    const r = await agent.runTurn({
      base, settings, history: [], userText: '看看工作区里有哪些文件', workspace: ws,
      onDelta: null, onTool: () => {}, onResearch: () => {}, signal: null,
    });
    const text = typeof r === 'string' ? r : (r && (r.text || r.answer)) || '';
    return text;
  };
  const a = await run(0);
  const b = await run(60);
  console.log('不限时兜底回答 ' + String(a).length + ' 字：' + String(a).replace(/\n/g, ' ').slice(0, 80));
  console.log('设 60 字时兜底回答 ' + String(b).length + ' 字：' + String(b).replace(/\n/g, ' ').slice(0, 80));
  server.close();
});


