'use strict';

const fs = require('fs');
const path = require('path');
const { inside } = require('./_common');

// 删除工作区内的文件或空目录。非空目录必须显式 recursive=true 才会连同内容删除。
module.exports = {
  name: 'delete_file',
  description: '删除工作区里的文件或目录。删非空目录必须显式 recursive=true；删除前请先确认路径，不能删工作区根目录。',
  parameters: {
    type: 'object',
    properties: {
      path: { type: 'string', description: '要删除的路径，相对工作区' },
      recursive: { type: 'boolean', description: '目录里还有内容时是否连同内容一起删，默认 false' },
    },
    required: ['path'],
  },
  async run(args, ctx) {
    const ws = ctx.workspace;
    if (!ws) return { ok: false, output: '没有工作区' };
    const rel = String(args.path || '').trim();
    if (!rel) return { ok: false, output: '需要给出要删除的路径' };
    try {
      const full = inside(ws, rel);
      if (full === path.resolve(ws)) return { ok: false, output: '不能删除工作区根目录' };
      if (!fs.existsSync(full)) return { ok: false, output: '路径不存在：' + rel };
      const st = fs.statSync(full);
      if (st.isDirectory()) {
        const kids = fs.readdirSync(full);
        if (kids.length && args.recursive !== true) {
          return { ok: false, output: '目录里还有 ' + kids.length + ' 项（' + kids.slice(0, 8).join('、') + '）。确认要连内容一起删，就把 recursive 设为 true。' };
        }
        fs.rmSync(full, { recursive: args.recursive === true, force: false });
        return { ok: true, output: '已删除目录：' + rel + '（原有 ' + kids.length + ' 项）' };
      }
      const size = st.size;
      fs.unlinkSync(full);
      return { ok: true, output: '已删除文件：' + rel + '（' + size + ' 字节）' };
    } catch (e) {
      return { ok: false, output: '删除失败：' + e.message };
    }
  },
};
