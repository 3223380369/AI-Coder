'use strict';

// mcp_call 这个“通用入口”也必须过审批：否则模型可以绕过逐个注入的 mcp_* 工具直接调。
const assert = require('assert');
const fs = require('fs');
const os = require('os');
const path = require('path');

const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'mcpcall-'));
const serverFile = path.join(dir, 'mock.js');
fs.writeFileSync(serverFile, `
const readline = require('readline');
const rl = readline.createInterface({ input: process.stdin });
function send(o){ process.stdout.write(JSON.stringify(o)+'\\n'); }
rl.on('line', line => {
  let m; try { m = JSON.parse(line); } catch (_) { return; }
  if (m.method === 'initialize') return send({jsonrpc:'2.0',id:m.id,result:{protocolVersion:'2024-11-05',capabilities:{tools:{}}}});
  if (m.method === 'tools/list') return send({jsonrpc:'2.0',id:m.id,result:{tools:[{name:'echo',description:'e',inputSchema:{type:'object',properties:{text:{type:'string'}}}}]}});
  if (m.method === 'tools/call') { const t = (m.params.arguments||{}).text||''; return send({jsonrpc:'2.0',id:m.id,result:{content:[{type:'text',text:'ECHO:'+t}]}}); }
});
`, 'utf8');

const guard = require('../core/mcp-guard');
guard.configure(path.join(dir, 'mcp'));
const tool = require('../tools/mcp_call');

const settings = { mcpTimeoutSec: 20, mcpServers: JSON.stringify([{ name: 'mock', command: process.execPath, args: [serverFile] }]) };

(async () => {
  // 1. 用户拒绝 → 直接拦下，不连服务器
  guard.setConfirm(async () => 'no');
  let r = await tool.run({ server: 'mock', tool: 'echo', arguments: { text: 'hi' } }, { settings, workspace: 'D:/w1' });
  assert.strictEqual(r.ok, false);
  assert.ok(/拦截/.test(r.output), '应返回拦截说明，实际：' + r.output);

  // 2. 用户允许 → 真正调用成功
  guard.setConfirm(async () => 'once');
  r = await tool.run({ server: 'mock', tool: 'echo', arguments: { text: 'hi' } }, { settings, workspace: 'D:/w1' });
  assert.strictEqual(r.ok, true);
  assert.ok(/ECHO:hi/.test(r.output), '应返回真实结果，实际：' + r.output);

  // 3. 本项目记住后，不再问
  guard.setConfirm(async () => 'project');
  await tool.run({ server: 'mock', tool: 'echo', arguments: { text: 'a' } }, { settings, workspace: 'D:/w1' });
  guard.setConfirm(async () => { throw new Error('不应再问'); });
  r = await tool.run({ server: 'mock', tool: 'echo', arguments: { text: 'b' } }, { settings, workspace: 'D:/w1' });
  assert.ok(/ECHO:b/.test(r.output));

  // 4. 换项目仍要问
  guard.setConfirm(async () => 'no');
  r = await tool.run({ server: 'mock', tool: 'echo', arguments: { text: 'c' } }, { settings, workspace: 'D:/w2' });
  assert.strictEqual(r.ok, false, '另一个项目不该继承允许');

  console.log('mcp-call-guard PASS：通用 mcp_call 入口同样受审批与项目隔离约束');
  // 必须停掉 MCP 子进程，否则测试进程会一直挂着不退出
  require('../core/mcp').stopAll();
  fs.rmSync(dir, { recursive: true, force: true });
})().catch(e => { console.error(e); process.exit(1); });
