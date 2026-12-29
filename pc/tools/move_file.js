'use strict';

const fs = require('fs');
const path = require('path');
const { inside } = require('./_common');

// 移动或重命名工作区内的文件/目录。跨盘或目标已存在时如实报错，不静默覆盖。
module.exports = {
  name: 'move_file',
  description: '把工作区里的文件或目录移动到新位置，也可以用来重命名。目标已存在时默认不覆盖，要覆盖需显式 overwrite=true。只在工作区内操作。',
  parameters: {
    type: 'object',
    properties: {
      from: { type: 'string', description: '要移动的原路径，相对工作区' },
      to: { type: 'string', description: '目标路径，相对工作区；父目录不存在会自动创建' },
      overwrite: { type: 'boolean', description: '目标已存在时是否覆盖，默认 false' },
    },
    required: ['from', 'to'],
  },
  async run(args, ctx) {
    const ws = ctx.workspace;
    if (!ws) return { ok: false, output: '没有工作区' };
    const fromRel = String(args.from || '').trim();
    const toRel = String(args.to || '').trim();
    if (!fromRel || !toRel) return { ok: false, output: '需要同时给出原路径和目标路径' };
    try {
      const src = inside(ws, fromRel);
      const dst = inside(ws, toRel);
      if (src === path.resolve(ws)) return { ok: false, output: '不能移动工作区根目录' };
      if (!fs.existsSync(src)) return { ok: false, output: '原路径不存在：' + fromRel };
      let dstExists = false;
      try { dstExists = fs.existsSync(dst); } catch (_) {}
      if (dstExists && args.overwrite !== true) {
        return { ok: false, output: '目标已存在：' + toRel + '。确实要覆盖就把 overwrite 设为 true。' };
      }
      const parent = path.dirname(dst);
      if (!fs.existsSync(parent)) fs.mkdirSync(parent, { recursive: true });
      if (dstExists) fs.rmSync(dst, { recursive: true, force: true });
      try {
        fs.renameSync(src, dst);
      } catch (e) {
        // 跨盘时 rename 会失败，退回复制 + 删除。
        if (e.code !== 'EXDEV') throw e;
        fs.cpSync(src, dst, { recursive: true });
        fs.rmSync(src, { recursive: true, force: true });
      }
      const st = fs.statSync(dst);
      return {
        ok: true,
        output: ['已移动：' + fromRel + ' → ' + toRel, '类型：' + (st.isDirectory() ? '目录' : '文件'), '大小：' + (st.isDirectory() ? '（目录）' : st.size + ' 字节')].join('\n'),
      };
    } catch (e) {
      return { ok: false, output: '移动失败：' + e.message };
    }
  },
};
