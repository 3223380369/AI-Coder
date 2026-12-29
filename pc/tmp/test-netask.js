'use strict';
// 下载类命令三态确认：默认先问、批准后放行、关掉询问后直接拦。
const store = require('../core/store');
store.init({ getPath: () => process.env.APPDATA });

const sandbox = require('../core/sandbox');
const base = store.getSettings();
const ws = 'D:\\codeagent\\tmp\\p0-043-bridge';
const cmd = 'curl -s -m 10 https://example.com -o 确认测试.html';

(async () => {
  const s1 = Object.assign({}, base, { allowCodeExec: true, sandboxBlockNetwork: true, sandboxNetworkAsk: true });
  const r1 = await sandbox.run(cmd, { workspace: ws, timeout: 30, settings: s1, tool: 'test-netask' });
  console.log('第一态（默认先问）：');
  console.log('  通过=' + r1.ok + ' 需要确认=' + !!r1.needsNetworkApproval);
  console.log('  提示=' + (r1.error || ''));

  const r2 = await sandbox.run(cmd, { workspace: ws, timeout: 30, settings: s1, networkApproved: true, tool: 'test-netask' });
  console.log('第二态（用户批准后）：');
  console.log('  通过=' + r2.ok + ' 模式=' + (r2.mode || '') + ' 退出码=' + (r2.code));
  console.log('  输出=' + String(r2.output || r2.error || '').slice(0, 160).replace(/\s+/g, ' '));

  const s2 = Object.assign({}, base, { allowCodeExec: true, sandboxBlockNetwork: true, sandboxNetworkAsk: false });
  const r3 = await sandbox.run(cmd, { workspace: ws, timeout: 30, settings: s2, tool: 'test-netask' });
  console.log('第三态（关掉询问，走老规则直接拦）：');
  console.log('  通过=' + r3.ok + ' 需要确认=' + !!r3.needsNetworkApproval);
  console.log('  提示=' + String(r3.error || '').slice(0, 160));
})();
