'use strict';

const assert = require('assert');
const fs = require('fs');
const os = require('os');
const path = require('path');
const mcp = require('../core/mcp');
const toolbox = require('../core/toolbox');

const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'ai-coder-mcp-test-'));
const server = path.join(dir, 'mock-mcp.js');
fs.writeFileSync(server, `
const readline = require('readline');
const rl = readline.createInterface({ input: process.stdin });
function send(o){ process.stdout.write(JSON.stringify(o)+'\\n'); }
rl.on('line', line => {
  let m; try { m = JSON.parse(line); } catch (_) { return; }
  if (m.method === 'initialize') return send({jsonrpc:'2.0',id:m.id,result:{protocolVersion:'2024-11-05',capabilities:{tools:{}}}});
  if (m.method === 'tools/list') return send({jsonrpc:'2.0',id:m.id,result:{tools:[{name:'echo',description:'回显文本',inputSchema:{type:'object',properties:{text:{type:'string'}}}}]}});
  if (m.method === 'tools/call') {
    const text = m.params && m.params.arguments && m.params.arguments.text || '';
    return send({jsonrpc:'2.0',id:m.id,result:{content:[{type:'text',text:'ECHO:'+text}]}});
  }
});
`, 'utf8');

(async () => {
  const settings = { mcpTimeoutSec: 20, mcpServers: JSON.stringify([{ name: 'mock', command: process.execPath, args: [server] }]) };
  const list = await mcp.list(settings);
  assert.strictEqual(list.length, 1, '应连接 1 个 MCP 服务器');
  assert.strictEqual(list[0].ok, true, 'MCP 初始化应成功');
  assert.strictEqual(list[0].tools[0].name, 'echo', '应发现 echo 工具');
  const r = await mcp.call(settings, 'mock', 'echo', { text: 'hello' });
  assert.strictEqual(r.content[0].text, 'ECHO:hello', 'MCP 工具应真实回显');
  // 动态注入：MCP 发现结果应直接进入工具 schema，而不是只能手工转发。
  toolbox.reload();
  toolbox.registerExternal([{ name: 'mcp_mock_echo', description: 'mock', parameters: { type: 'object', properties: {} }, run: async () => ({ ok: true, output: 'injected' }) }]);
  assert.ok(toolbox.schemas().some(t => t.function.name === 'mcp_mock_echo'), '动态 MCP 工具应出现在 schema');
  assert.strictEqual((await toolbox.run('mcp_mock_echo', {})).output, 'injected');
  toolbox.clearExternal();
  assert.ok(!toolbox.schemas().some(t => t.function.name === 'mcp_mock_echo'), '清理后动态工具应移除');
  mcp.stopAll();
  fs.rmSync(dir, { recursive: true, force: true });
  console.log('mcp checks passed');
})().catch(e => { mcp.stopAll(); console.error(e); process.exit(1); });
