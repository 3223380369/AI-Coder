'use strict';

const assert = require('assert');
const { spawn } = require('child_process');
const path = require('path');

const proc = spawn(process.execPath, [path.join(__dirname, '..', 'scripts', 'mcp-server.js')], {
  stdio: ['pipe', 'pipe', 'pipe'],
  env: Object.assign({}, process.env, { AICODER_MODEL_BASE: 'http://127.0.0.1:1', AICODER_DATA: path.join(require('os').tmpdir(), 'aicoder-mcp-test') }),
});

let out = '';
const waiters = [];
proc.stdout.on('data', d => {
  out += String(d);
  const lines = out.split('\n');
  out = lines.pop();
  for (const line of lines) {
    if (!line.trim()) continue;
    try { waiters.forEach(w => w(JSON.parse(line))); } catch (_) {}
  }
});
proc.stderr.on('data', d => process.stderr.write(String(d)));

function rpc(obj) {
  return new Promise((resolve, reject) => {
    const t = setTimeout(() => reject(new Error('MCP 响应超时：' + JSON.stringify(obj))), 15000);
    waiters.push(msg => {
      if (msg.id === obj.id) { clearTimeout(t); resolve(msg); }
    });
    proc.stdin.write(JSON.stringify(obj) + '\n');
  });
}

(async () => {
  const init = await rpc({ jsonrpc: '2.0', id: 1, method: 'initialize', params: { protocolVersion: '2024-11-05' } });
  assert.strictEqual(init.result.serverInfo.name, 'ai-coder-deep-research');
  proc.stdin.write(JSON.stringify({ jsonrpc: '2.0', method: 'notifications/initialized' }) + '\n');
  const list = await rpc({ jsonrpc: '2.0', id: 2, method: 'tools/list' });
  assert.ok(list.result.tools.some(t => t.name === 'deep_research'), '必须暴露 deep_research');
  const schema = list.result.tools.find(t => t.name === 'deep_research').inputSchema;
  assert.ok(schema.properties.question, '必须有 question 参数');
  const missing = await rpc({ jsonrpc: '2.0', id: 3, method: 'tools/call', params: { name: 'nope', arguments: {} } });
  assert.ok(missing.result.isError, '未知工具必须报错');
  proc.kill();
  console.log('mcp server checks passed');
  process.exit(0);
})().catch(e => { proc.kill(); console.error(e); process.exit(1); });
