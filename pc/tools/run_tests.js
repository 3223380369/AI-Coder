'use strict';

const project = require('./run_project');
const store = require('../core/store');

module.exports = {
  name: 'run_tests',
  description: '兼容入口：自动识别并沙盒运行项目测试/构建/类型检查/lint（npm/pnpm/yarn/bun、pytest、Cargo、Go、Maven、Gradle、.NET、Ruby、PHP、Make、CMake），返回退出码、耗时、日志和真实改动文件。需要设置里允许沙盒执行。',
  parameters: {
    type: 'object',
    properties: {
      command: { type: 'string', description: '可选，显式命令；不填则自动识别' },
      script: { type: 'string', description: '可选，Node 项目的 script 名，如 test、lint' },
      kind: { type: 'string', enum: ['test', 'build', 'typecheck', 'lint', 'run'], description: '任务类型，默认 test' },
      cwd: { type: 'string', description: '可选，相对工作区的子目录' },
      timeout_sec: { type: 'integer', description: '可选，覆盖设置里的测试/构建超时' },
    },
    required: [],
  },
  async run(args, ctx) {
    const settings = (ctx && ctx.settings) || store.getSettings();
    if (!settings.allowCodeExec) {
      return { ok: false, output: '沙盒执行未启用：到「设置 → 工具与动态参数」勾选“允许沙盒执行项目与代码”，保存后再运行测试/构建。' };
    }
    const kind = String(args.kind || 'test').toLowerCase();
    const task = ['test', 'build', 'typecheck', 'lint', 'run'].includes(kind) ? kind : 'test';
    const explicit = String(args.command || '').trim();
    return project.run(Object.assign({}, args, {
      task: explicit ? 'custom' : task,
      command: explicit,
      preview: false,
    }), ctx);
  },
};
