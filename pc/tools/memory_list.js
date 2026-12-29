'use strict';

// 看当前项目记忆里都记了什么，便于核对与清理。
const projectMemory = require('../core/project-memory');

module.exports = {
  name: 'memory_list',
  description: '列出当前项目记忆里已经记下的内容（约定、目标、常用文件与常用命令）。',
  parameters: { type: 'object', properties: {}, required: [] },
  async run(args, ctx) {
    const r = projectMemory.list(ctx.workspace, ctx.settings);
    if (!r.count) return { ok: true, output: '这个项目还没有记下任何东西。' };
    const groups = {};
    for (const it of r.items) {
      const k = (projectMemory.KINDS && projectMemory.KINDS[it.kind]) || '其他';
      (groups[k] = groups[k] || []).push('- ' + it.text);
    }
    const body = Object.keys(groups).map(k => k + '：\n' + groups[k].join('\n')).join('\n\n');
    return { ok: true, output: '共 ' + r.count + ' 条（更新于 ' + (r.updatedAt || '未知') + '）\n\n' + body };
  },
};
