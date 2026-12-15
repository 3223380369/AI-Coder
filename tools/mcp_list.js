'use strict';

const mcp = require('../core/mcp');

module.exports = {
  name: 'mcp_list',
  description: '列出设置中配置的 MCP 服务器及其工具。先调用它发现工具，再用 mcp_call 执行；配置为空时返回未配置。',
  parameters: {
    type: 'object',
    properties: {},
  },
  async run(args, ctx) {
    const settings = ctx.settings || {};
    if (!String(settings.mcpServers || '').trim()) {
      return { ok: false, output: '未配置 MCP 服务器。请在「设置 → 工具」填入服务器 JSON（name/command/args/env）。' };
    }
    try {
      const r = await mcp.list(settings);
      const lines = [];
      for (const s of r) {
        if (!s.ok) { lines.push('✗ ' + s.server + '：' + s.error); continue; }
        lines.push('● ' + s.server + '（' + s.tools.length + ' 个工具）');
        for (const t of s.tools) lines.push('  - ' + t.name + '：' + (t.description || '').slice(0, 160));
      }
      return { ok: true, output: lines.join('\n') || '服务器没有返回工具' };
    } catch (e) {
      return { ok: false, output: 'MCP 工具发现失败：' + e.message };
    }
  },
};
