'use strict';

// MCP 的 HTTP 传输：验证 JSON 响应、事件流响应、会话头透传、通知不回包、错误与超时。
// 不用真实外部服务：本地起一个假端点，按协议行为回包。

const http = require('http');
const assert = require('assert');
const mcp = require('../core/mcp');

function startServer() {
  const seen = { headers: [], bodies: [], deletes: 0 };
  const server = http.createServer((req, res) => {
    let body = '';
    req.on('data', (c) => { body += c; });
    req.on('end', () => {
      if (req.method === 'DELETE') {
        seen.deletes += 1;
        res.writeHead(200); res.end();
        return;
      }
      seen.headers.push(req.headers);
      const msg = body ? JSON.parse(body) : {};
      seen.bodies.push(msg);
      if (msg.method === 'initialize') {
        res.writeHead(200, {
          'content-type': 'application/json',
          'mcp-session-id': 'sess-abc',
        });
        res.end(JSON.stringify({ jsonrpc: '2.0', id: msg.id, result: { protocolVersion: '2025-03-26', capabilities: {} } }));
        return;
      }
      if (!msg.id) { // 通知：按规范回 202，不带正文
        res.writeHead(202); res.end();
        return;
      }
      if (msg.method === 'tools/list') {
        // 用事件流回，模拟流式实现
        res.writeHead(200, { 'content-type': 'text/event-stream' });
        res.write('event: message\n');
        res.write('data: ' + JSON.stringify({ jsonrpc: '2.0', method: 'notifications/progress', params: { p: 1 } }) + '\n\n');
        res.write('event: message\n');
        res.write('data: ' + JSON.stringify({ jsonrpc: '2.0', id: msg.id, result: { tools: [{ name: 'echo', description: '回显', inputSchema: { type: 'object' } }] } }) + '\n\n');
        res.end();
        return;
      }
      if (msg.method === 'tools/call') {
        if (msg.params && msg.params.name === 'boom') {
          res.writeHead(200, { 'content-type': 'application/json' });
          res.end(JSON.stringify({ jsonrpc: '2.0', id: msg.id, error: { message: '工具执行失败' } }));
          return;
        }
        res.writeHead(200, { 'content-type': 'application/json' });
        res.end(JSON.stringify({ jsonrpc: '2.0', id: msg.id, result: { content: [{ type: 'text', text: '收到：' + (msg.params.arguments && msg.params.arguments.text) }] } }));
        return;
      }
      res.writeHead(404); res.end('unknown method');
    });
  });
  return new Promise((resolve) => {
    server.listen(0, '127.0.0.1', () => resolve({ server, seen, port: server.address().port }));
  });
}

(async () => {
  const { server, seen, port } = await startServer();
  const settings = {
    mcpServers: JSON.stringify([
      { name: '远程', url: 'http://127.0.0.1:' + port + '/mcp', headers: { 'x-token': 'k1' } },
    ]),
    mcpTimeoutSec: 10,
  };

  // 配置解析：url 走 HTTP，缺 url 又没有 command 要明确报错
  const parsed = mcp.parseServers(settings.mcpServers);
  assert.strictEqual(parsed[0].transport, 'http', '写了 url 的服务器必须识别为 HTTP');
  assert.strictEqual(parsed[0].headers['x-token'], 'k1', '自定义请求头必须保留');
  assert.throws(() => mcp.parseServers(JSON.stringify([{ name: '空' }])), /缺少 command/, '既没 url 也没 command 要报错');
  // 请求头里放中文会被网络层拒绝，要在配置阶段就说清楚是哪个头
  assert.throws(
    () => mcp.parseServers(JSON.stringify([{ name: '中文头', url: 'http://127.0.0.1:1/mcp', headers: { 'x-token': '现场验收' } }])),
    /请求头「x-token」里有中文/,
    '请求头含中文要给出能看懂的报错'
  );

  // 列工具：事件流响应 + 会话头 + 自定义头
  const list = await mcp.list(settings);
  assert.strictEqual(list.length, 1);
  assert.strictEqual(list[0].ok, true, 'HTTP 服务器应当列工具成功：' + JSON.stringify(list[0]));
  assert.strictEqual(list[0].tools[0].name, 'echo');
  assert.ok(seen.headers.some(h => h['x-token'] === 'k1'), '自定义请求头必须真的发出去');
  assert.ok(seen.headers.some(h => h['mcp-session-id'] === 'sess-abc'), '拿到会话标识后后续请求必须带上');
  assert.ok(seen.headers.some(h => /text\/event-stream/.test(String(h.accept))), '必须声明能接收事件流');

  // 调用：普通 JSON 响应
  const r = await mcp.call(settings, '远程', 'echo', { text: '你好' });
  assert.ok(r && r.content && /收到：你好/.test(r.content[0].text), '调用结果要能解析出来');

  // 服务端报错要抛出来，而不是当成功
  await assert.rejects(() => mcp.call(settings, '远程', 'boom', {}), /工具执行失败/);

  // 找不到服务器要明确报错
  await assert.rejects(() => mcp.call(settings, '不存在', 'echo', {}), /没有找到 MCP 服务器/);

  mcp.stopAll();
  await new Promise(r2 => setTimeout(r2, 200));
  assert.ok(seen.deletes >= 1, '关闭会话时应当向服务端发 DELETE 注销');

  // 超时：端点不回包
  const slow = http.createServer((req, res) => { /* 故意不响应 */ });
  await new Promise(r3 => slow.listen(0, '127.0.0.1', r3));
  const slowPort = slow.address().port;
  const slowSettings = {
    mcpServers: JSON.stringify([{ name: '慢', url: 'http://127.0.0.1:' + slowPort + '/mcp' }]),
    mcpTimeoutSec: 1,
  };
  const t0 = Date.now();
  const slowList = await mcp.list(slowSettings);
  assert.strictEqual(slowList[0].ok, false, '端点不回包时必须如实标记失败');
  assert.ok(/超时/.test(slowList[0].error || ''), '失败原因要说超时，实际：' + slowList[0].error);
  assert.ok(Date.now() - t0 < 6000, '超时应当按配置生效，不能一直挂着');
  mcp.stopAll();
  server.close();
  slow.close();

  console.log('mcp-http PASS：JSON 与事件流两种响应、会话头与自定义头透传、通知不回包、错误与超时都正确');
})().catch((e) => {
  console.error('mcp-http FAIL：' + (e && e.message));
  process.exit(1);
});
