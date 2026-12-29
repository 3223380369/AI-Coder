const http = require('http');
const readline = require('readline');
const rl = readline.createInterface({ input: process.stdin });
function send(o) { process.stdout.write(JSON.stringify(o) + '\n'); }
rl.on('line', (line) => {
  let m;
  try { m = JSON.parse(line); } catch (e) { return; }
  if (m.method === 'initialize') {
    send({ jsonrpc: '2.0', id: m.id, result: { protocolVersion: '2024-11-05', capabilities: { tools: {} }, serverInfo: { name: '核验服务', version: '1.0.0' } } });
  } else if (m.method === 'notifications/initialized') {
  } else if (m.method === 'tools/list') {
    send({ jsonrpc: '2.0', id: m.id, result: { tools: [{ name: '算加法', description: '把两个数字相加，用于确认外部工具调用链是否真的通', inputSchema: { type: 'object', properties: { a: { type: 'number' }, b: { type: 'number' } }, required: ['a', 'b'] } }] } });
  } else if (m.method === 'tools/call') {
    const a = Number((m.params && m.params.arguments && m.params.arguments.a) || 0);
    const b = Number((m.params && m.params.arguments && m.params.arguments.b) || 0);
    send({ jsonrpc: '2.0', id: m.id, result: { content: [{ type: 'text', text: '和是 ' + (a + b) }] } });
  } else if (m.id !== undefined) {
    send({ jsonrpc: '2.0', id: m.id, error: { code: -32601, message: '不支持的方法：' + m.method } });
  }
});
