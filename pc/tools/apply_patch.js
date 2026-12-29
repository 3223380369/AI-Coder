'use strict';

const fs = require('fs');
const path = require('path');
const { inside } = require('./_common');

// 按行号区间打补丁：适合“把第 12 到 20 行换掉”这种定位明确的修改。
// 与按原文片段替换的改文件工具互补：原文重复、不好唯一定位时用这个更稳。
module.exports = {
  name: 'apply_patch',
  description: '按行号区间修改文件：把第 start_line 到 end_line 行替换成给定内容。end_line 小于 start_line 表示在该位置插入。改完会报前后行数，便于核对。',
  parameters: {
    type: 'object',
    properties: {
      path: { type: 'string', description: '要修改的文件，相对工作区' },
      start_line: { type: 'integer', description: '起始行号，从 1 开始' },
      end_line: { type: 'integer', description: '结束行号，含这一行；要插入就填比起始行小 1 的数' },
      content: { type: 'string', description: '替换后的内容；留空表示删除这段行' },
    },
    required: ['path', 'start_line', 'end_line', 'content'],
  },
  async run(args, ctx) {
    const ws = ctx.workspace;
    if (!ws) return { ok: false, output: '没有工作区' };
    const rel = String(args.path || '').trim();
    if (!rel) return { ok: false, output: '需要给出文件路径' };
    try {
      const full = inside(ws, rel);
      if (!fs.existsSync(full)) return { ok: false, output: '文件不存在：' + rel };
      const st = fs.statSync(full);
      if (st.isDirectory()) return { ok: false, output: '这是一个目录，不是文件：' + rel };
      if (st.size > 8 * 1024 * 1024) return { ok: false, output: '文件超过 8MB，按行号改不可靠，建议改用批量替换工具' };

      const raw = fs.readFileSync(full, 'utf8');
      const eol = raw.includes('\r\n') ? '\r\n' : '\n';
      const lines = raw.length ? raw.split(/\r?\n/) : [];
      const start = Number(args.start_line);
      const end = Number(args.end_line);
      if (!Number.isInteger(start) || start < 1) return { ok: false, output: '起始行号必须是不小于 1 的整数' };
      if (!Number.isInteger(end)) return { ok: false, output: '结束行号必须是整数' };
      if (end > lines.length + 1) return { ok: false, output: '结束行号超出文件总行数（当前 ' + lines.length + ' 行）' };
      if (end >= start && start > lines.length) return { ok: false, output: '起始行号超出文件总行数（当前 ' + lines.length + ' 行）' };

      const insert = [].concat(args.content == null ? [] : String(args.content).split(/\r?\n/));
      const from = start - 1;
      const delCount = end >= start ? end - start + 1 : 0;
      const before = lines.length;
      lines.splice(from, delCount, ...insert);
      fs.writeFileSync(full, lines.join(eol), 'utf8');
      return {
        ok: true,
        output: [
          '已按行号改好：' + rel,
          '改动位置：第 ' + start + ' 到 ' + (end >= start ? end : start - 1) + ' 行（删 ' + delCount + ' 行，写入 ' + insert.length + ' 行）',
          '行数变化：' + before + ' → ' + lines.length,
        ].join('\n'),
      };
    } catch (e) {
      return { ok: false, output: '打补丁失败：' + e.message };
    }
  },
};
