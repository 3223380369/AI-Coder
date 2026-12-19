'use strict';

// MCP 审批记录：查看某个项目已经允许了哪些外部工具，并能逐项撤销。
// 撤销只影响存储，下一次调用会重新弹审批框。

const mcpGuard = require('../../core/mcp-guard');

module.exports = function registerMcpGuardIpc({ ipcMain, store }) {
  ipcMain.handle('mcpGuard:list', async () => {
    try {
      return Object.assign({ ok: true }, mcpGuard.snapshot(store.workspace()));
    } catch (e) {
      return { ok: false, error: e.message, global: [], project: [], workspace: '' };
    }
  });

  // 不传 server 表示清空该范围的全部记录；scope 为 project 或 global
  ipcMain.handle('mcpGuard:revoke', async (e, req) => {
    const r = req || {};
    const scope = r.scope === 'global' ? 'global' : 'project';
    try {
      const changed = mcpGuard.revoke(store.workspace(), r.server || '', r.tool || '', scope);
      return { ok: true, changed, snapshot: mcpGuard.snapshot(store.workspace()) };
    } catch (err) {
      return { ok: false, error: err.message };
    }
  });

  // 按当前保存的配置真实连一次：列出每个服务器走哪种传输、连不连得上、有哪些工具。
  // 面向用户的「保存前先试一下」，只读取工具清单，不调用任何工具，也不写任何数据。
  ipcMain.handle('mcp:probe', async () => {
    try {
      const mcp = require('../../core/mcp');
      const settings = store.getSettings();
      if (!String(settings.mcpServers || '').trim()) return { ok: true, servers: [], note: '还没有配置 MCP 服务器' };
      const list = await mcp.list(settings);
      return {
        ok: true,
        servers: (list || []).map(s => ({
          server: s.server,
          transport: s.transport || 'stdio',
          way: s.transport === 'http' ? '远程端点' : '本机命令',
          ok: !!s.ok,
          error: s.error || '',
          tools: (s.tools || []).map(t => t.name),
        })),
      };
    } catch (e) {
      return { ok: false, error: e.message };
    }
  });

  // 自检：走与模型调用完全相同的链路（内置 mcp_call 工具），真实弹审批框、真实执行。
  // 用来确认“弹窗→允许→调用→落盘”这条链路本身是通的，不依赖模型是否肯发工具调用。
  ipcMain.handle('mcpGuard:selfTest', async (e, req) => {
    const r = req || {};
    try {
      const call = require('../../tools/mcp_call');
      const settings = store.getSettings();
      const list = (() => {
        try { return JSON.parse(settings.mcpServers || '[]'); } catch (_) { return []; }
      })();
      const srv = r.server ? list.find(x => x && x.name === r.server) : list[0];
      if (!srv) return { ok: false, error: '还没有配置任何 MCP 服务器' };
      // 工具名不指定时，让 mcp 模块自己发现第一个工具
      let toolName = r.tool || '';
      if (!toolName) {
        const mcp = require('../../core/mcp');
        const found = await mcp.list(settings);
        const one = (found || []).find(x => x && x.ok && x.tools && x.tools.length);
        if (!one) return { ok: false, error: '这个服务器没有发现任何工具' };
        toolName = one.tools[0].name;
      }
      const args = r.args && typeof r.args === 'object' ? r.args : {};
      const out = await call.run({ server: srv.name, tool: toolName, arguments: args }, { settings, workspace: store.workspace() });
      return { ok: !!(out && out.ok), output: String((out && out.output) || ''), server: srv.name, tool: toolName };
    } catch (err) {
      return { ok: false, error: err.message };
    }
  });
};
