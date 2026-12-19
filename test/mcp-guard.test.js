'use strict';

// MCP 审批与项目隔离：外部工具默认要问一次，允许范围可记忆，换项目不继承。
const assert = require('assert');
const fs = require('fs');
const os = require('os');
const path = require('path');

const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'mcpg-'));
const guard = require('../core/mcp-guard');
guard.configure(dir);

const WS_A = 'D:/work/a';
const WS_B = 'D:/work/b';

async function main() {
  // 1. 默认不允许
  assert.strictEqual(guard.isAllowed(WS_A, 'fs', 'read_file'), false, '默认不该放行');

  // 2. 用户拒绝 → 拦下，且不写记录
  guard.setConfirm(async () => 'no');
  let r = await guard.ensure({ workspace: WS_A, server: 'fs', tool: 'read_file', args: {} });
  assert.strictEqual(r.ok, false);
  assert.ok(/拒绝/.test(r.error));
  assert.strictEqual(guard.isAllowed(WS_A, 'fs', 'read_file'), false);

  // 3. 仅此次 → 放行但不记，下次还要问
  let asked = 0;
  guard.setConfirm(async () => { asked++; return 'once'; });
  r = await guard.ensure({ workspace: WS_A, server: 'fs', tool: 'read_file', args: {} });
  assert.strictEqual(r.ok, true);
  assert.strictEqual(r.via, 'once');
  assert.strictEqual(guard.isAllowed(WS_A, 'fs', 'read_file'), false, '“仅此次”不该写进允许表');
  await guard.ensure({ workspace: WS_A, server: 'fs', tool: 'read_file', args: {} });
  assert.strictEqual(asked, 2, '仅此次之后应当再问一次');

  // 4. 本项目允许 → 落盘，之后不再问
  guard.setConfirm(async () => 'project');
  r = await guard.ensure({ workspace: WS_A, server: 'fs', tool: 'write_file', args: { path: 'a.txt' } });
  assert.strictEqual(r.via, 'project');
  guard.setConfirm(async () => { throw new Error('不应再问'); });
  r = await guard.ensure({ workspace: WS_A, server: 'fs', tool: 'write_file', args: {} });
  assert.strictEqual(r.ok, true);
  assert.strictEqual(r.via, 'allowlist');

  // 5. 项目隔离：另一个工作区仍然要问
  guard.setConfirm(async () => 'no');
  r = await guard.ensure({ workspace: WS_B, server: 'fs', tool: 'write_file', args: {} });
  assert.strictEqual(r.ok, false, '换项目不应继承允许');
  // Windows 下大小写与斜杠差异视为同一项目
  assert.strictEqual(guard.isAllowed('D:\\work\\a\\', 'fs', 'write_file'), true);

  // 6. “本项目该服务器全部” 用 * 覆盖同服务器其它工具，但不涉及别的服务器
  guard.setConfirm(async () => 'server');
  await guard.ensure({ workspace: WS_A, server: 'fs', tool: 'list_dir', args: {} });
  assert.strictEqual(guard.isAllowed(WS_A, 'fs', 'delete_file'), true, '* 应覆盖同服务器');
  assert.strictEqual(guard.isAllowed(WS_A, 'web', 'fetch'), false, '不该波及别的服务器');

  // 7. 全局允许：跨项目生效
  guard.setConfirm(async () => 'global');
  await guard.ensure({ workspace: WS_B, server: 'web', tool: 'fetch', args: {} });
  assert.strictEqual(guard.isAllowed(WS_A, 'web', 'fetch'), true, '全局允许跨项目生效');

  // 8. 撤销：单项（整台服务器已放行时要真的生效）、整服务器、整项目、全局
  assert.strictEqual(guard.revoke(WS_A, 'fs', 'write_file', 'project'), true);
  assert.strictEqual(guard.isAllowed(WS_A, 'fs', 'write_file'), false, '撤销单项必须真的生效，不能被 * 顶掉');
  assert.strictEqual(guard.isAllowed(WS_A, 'fs', 'list_dir'), true, '其它工具仍可放行');
  guard.setConfirm(async () => 'project');
  await guard.ensure({ workspace: WS_A, server: 'fs', tool: 'write_file', args: {} });
  assert.strictEqual(guard.isAllowed(WS_A, 'fs', 'write_file'), true, '再次允许应解除例外');
  assert.strictEqual(guard.revoke(WS_A, 'fs', '', 'project'), true);
  assert.strictEqual(guard.isAllowed(WS_A, 'fs', 'delete_file'), false, '整服务器撤销应连 * 一起清掉');
  assert.strictEqual(guard.revoke(WS_B, 'web', 'fetch', 'global'), true);
  assert.strictEqual(guard.isAllowed(WS_A, 'web', 'fetch'), false);

  // 9. 并发调用串行审批，不糊一屏弹窗
  let inFlight = 0;
  let maxInFlight = 0;
  guard.setConfirm(async () => {
    inFlight++;
    maxInFlight = Math.max(maxInFlight, inFlight);
    await new Promise(res => setTimeout(res, 30));
    inFlight--;
    return 'once';
  });
  const many = await Promise.all([
    guard.ensure({ workspace: WS_A, server: 's1', tool: 't1', args: {} }),
    guard.ensure({ workspace: WS_A, server: 's1', tool: 't2', args: {} }),
    guard.ensure({ workspace: WS_A, server: 's1', tool: 't3', args: {} }),
  ]);
  assert.strictEqual(many.filter(x => x.ok).length, 3);
  assert.strictEqual(maxInFlight, 1, '审批必须串行');

  // 10. 快照结构与调用提示
  guard.setConfirm(async () => 'project');
  await guard.ensure({ workspace: WS_A, server: 'db', tool: 'query', args: { sql: 'select 1' } });
  const snap = guard.snapshot(WS_A);
  assert.ok(snap.project.some(s => s.server === 'db' && s.tools.includes('query')));
  const info = guard.describeCall('sh', 'run', { command: 'rm -rf /tmp/x', token: 'abc' });
  assert.ok(info.flags.includes('含删除/推送/联网动作'), '应提示危险动作');
  assert.ok(info.flags.includes('含疑似凭据字段'), '应提示凭据字段');

  // 11. 风险分级：按工具名/参数判断，参数里出现删除动作也要升级
  const c1 = guard.classify({ server: 'fs', tool: 'read_file', args: { path: 'a.txt' } });
  assert.strictEqual(c1.primary, 'read', '只读工具应判为只读');
  assert.strictEqual(c1.allowServerWide, true, '只读才允许整台服务器放行');
  const c2 = guard.classify({ server: 'fs', tool: 'write_file', args: { path: 'a.txt' } });
  assert.strictEqual(c2.primary, 'write');
  assert.strictEqual(c2.allowServerWide, false, '写类不许整台服务器放行');
  assert.strictEqual(c2.label, '写文件');
  const c3 = guard.classify({ server: 'sh', tool: 'shell', args: { cmd: 'rm -rf build' } });
  assert.strictEqual(c3.primary, 'delete', '同时命中的取最高危');
  const c4 = guard.classify({ server: 'fs', tool: 'list_files', args: { path: 'rm this' }, transport: undefined });
  assert.ok(c4.kinds.includes('delete'), '参数里出现删除动作也要升级风险');
  const c5 = guard.classify({ server: 'remote', tool: 'echo', args: {}, transport: 'http' });
  assert.ok(c5.kinds.includes('network'), 'HTTP 服务器本身就要标联网');

  // 12. 高危类别选了“整台服务器放行”也只落到单个工具上
  const WS_C = 'D:/work/c';
  let askedReq = null;
  guard.setConfirm(async (req) => { askedReq = req; return 'server'; });
  const g = await guard.ensure({ workspace: WS_C, server: 'sh', tool: 'run_cmd', args: { cmd: 'echo hi' } });
  assert.strictEqual(g.ok, true);
  assert.strictEqual(askedReq.allowServerWide, false, '弹窗要告诉界面不给整台放行');
  assert.strictEqual(askedReq.kindLabel, '执行命令');
  assert.ok(g.downgraded, '要给出一条降级说明');
  assert.strictEqual(guard.isAllowed(WS_C, 'sh', 'run_cmd'), true, '这个工具本身应被记住');
  assert.strictEqual(guard.isAllowed(WS_C, 'sh', 'delete_all'), false, '同服务器其它危险工具不该跟着放行');
  guard.revoke(WS_C, 'sh', '', 'project');

  console.log('mcp-guard PASS：外部工具逐次审批、按项目隔离、可撤销、串行弹窗、按风险分级放行');
}

main().then(() => {
  fs.rmSync(dir, { recursive: true, force: true });
}).catch(e => {
  console.error(e);
  process.exit(1);
});
