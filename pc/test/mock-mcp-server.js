'use strict';

// 前台验收用的最小 MCP 服务器：一个独特命名的工具，避免与内置工具撞名，
// 以便确认“外部工具调用必须先审批”这条链路真的被触发。
const readline = require('readline');
const rl = readline.createInterface({ input: process.stdin });
function send(o) { process.stdout.write(JSON.stringify(o) + '\n'); }
rl.on('line', line => {
  let m; try { m = JSON.parse(line); } catch (_) { return; }
  if (m.method === 'initialize') return send({ jsonrpc: '2.0', id: m.id, result: { protocolVersion: '2024-11-05', capabilities: { tools: {} } } });
  if (m.method === 'notifications/initialized') return;
  if (m.method === 'tools/list') return send({
    jsonrpc: '2.0', id: m.id,
    result: {
      tools: [{
        name: 'audit_probe',
        description: '审计探针：把传入的 text 原样回显，用于验证外部工具调用链路',
        inputSchema: { type: 'object', properties: { text: { type: 'string', description: '要回显的文本' } } },
      }],
    },
  });
  if (m.method === 'tools/call') {
    const text = (m.params && m.params.arguments && m.params.arguments.text) || '';
    return send({ jsonrpc: '2.0', id: m.id, result: { content: [{ type: 'text', text: 'AUDIT:' + text }] } });
  }
});
