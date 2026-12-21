'use strict';

// 让模型自己把“长期有用的事”记进项目记忆，下次对话自动带上。
const projectMemory = require('../core/project-memory');

module.exports = {
  name: 'memory_note',
  description: '把长期有用的信息记进项目记忆：项目约定、编码规范、长期目标、关键事实。只记以后还用得上的内容，一次性任务不要记。',
  parameters: {
    type: 'object',
    properties: {
      text: { type: 'string', description: '要记住的内容，一句话说清' },
      kind: { type: 'string', enum: ['goal', 'convention', 'fact'], description: '类型：目标、约定、事实，默认事实' },
    },
    required: ['text'],
  },
  async run(args, ctx) {
    const kind = String(args.kind || 'fact');
    const r = projectMemory.remember(ctx.workspace, ctx.settings, kind, args.text);
    if (!r.ok) return { ok: false, output: '没记住：' + (r.error || '未知原因') };
    const label = (projectMemory.KINDS && projectMemory.KINDS[r.kind]) || '事实';
    return { ok: true, output: '已记进项目记忆（' + label + '）：' + r.text + '\n下次对话会自动带上，不用用户再讲。' };
  },
};
