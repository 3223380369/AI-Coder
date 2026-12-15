'use strict';

const mcp = require('../core/mcp');

module.exports = {
  name: 'mcp_call',
  description: '调用已配置 MCP 服务器上的工具。先用 mcp_list 查服务器和工具名；args 传 JSON 对象。',
  parameters: {
    type: 'object',
    properties: {
      server: { type: 'string', description: 'MCP 服务器名（mcp_list 返回的 server）' },
      tool: { type: 'string', description: '工具名（mcp_list 返回的 name）' },
      arguments: { type: 'object', description: '传给 MCP 工具的 JSON 参数' },
    },
    required: ['server', 'tool'],
  },
  async run(args, ctx) {
    const settings = ctx.settings || {};
    if (!String(settings.mcpServers || '').trim()) return { ok: false, output: '未配置 MCP 服务器。' };
    try {
      const r = await mcp.call(settings, args.server, args.tool, args.arguments);
      const content = r && Array.isArray(r.content) ? r.content : [];
      const text = content.map(c => {
        if (!c) return '';
        if (c.type === 'text') return String(c.text || '');
        if (c.type === 'image') return '[图片 ' + String(c.mimeType || '') + ']';
        if (c.type === 'audio') return '[音频 ' + String(c.mimeType || '') + ']';
        return JSON.stringify(c);
      }).filter(Boolean).join('\n');
      return {
        ok: !(r && r.isError),
        output: (r && r.isError ? '[MCP 工具返回错误]\n' : '') + (text || JSON.stringify(r || {}).slice(0, 20000)),
      };
    } catch (e) {
      return { ok: false, output: 'MCP 调用失败：' + e.message };
    }
  },
};
