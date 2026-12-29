'use strict';

const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const { inside } = require('./_common');

function sha256(file) {
  return new Promise((resolve, reject) => {
    const h = crypto.createHash('sha256');
    const s = fs.createReadStream(file);
    s.on('data', d => h.update(d));
    s.on('error', reject);
    s.on('end', () => resolve(h.digest('hex')));
  });
}

module.exports = {
  name: 'file_info',
  description: '读取工作区文件/目录的大小、时间、类型、文本行数和 SHA-256，不改文件内容。用于核对产物、判断是否被截断、比较文件是否变化。',
  parameters: {
    type: 'object',
    properties: {
      path: { type: 'string', description: '相对工作区的路径' },
      hash: { type: 'boolean', description: '是否计算 SHA-256，默认 true；大文件可设 false' },
      preview_lines: { type: 'integer', description: '文本文件预览行数，默认 5，0 不预览' },
    },
    required: ['path'],
  },
  async run(args, ctx) {
    const ws = ctx.workspace;
    if (!ws) return { ok: false, output: '没有工作区' };
    const rel = String(args.path || '');
    let full;
    try {
      full = inside(ws, rel, { allowOutside: true });
      // 不存在要直接说清楚，别把系统英文报错丢给模型和用户（模型看到 ENOENT 会当成程序坏了）。
      if (!fs.existsSync(full)) return { ok: false, output: '路径不存在：' + rel + '。先用看目录确认它在不在、名字对不对。' };
      const st = fs.statSync(full);
      if (st.isDirectory()) {
        let n = 0;
        try { n = fs.readdirSync(full).length; } catch (_) {}
        return { ok: true, output: ['类型: 目录', '路径: ' + rel, '子项: ' + n, '修改时间: ' + st.mtime.toISOString()].join('\n') };
      }
      const ext = path.extname(full).toLowerCase();
      const binary = ['.png', '.jpg', '.jpeg', '.webp', '.gif', '.bmp', '.ico', '.mp3', '.wav', '.m4a', '.mp4', '.mov', '.mkv', '.webm', '.zip', '.apk', '.exe', '.dll', '.so', '.gguf', '.bin', '.pdf'].includes(ext);
      const out = [
        '类型: 文件 (' + (ext || '无扩展名') + ')',
        '路径: ' + rel,
        '大小: ' + st.size + ' 字节 (' + (st.size / 1024).toFixed(1) + ' KB)',
        '修改时间: ' + st.mtime.toISOString(),
        '可读: ' + (st.size <= 64 * 1024 * 1024 ? '是' : '文件超过 64MB，未读取正文'),
      ];
      if (args.hash !== false && st.size <= 512 * 1024 * 1024) out.push('SHA-256: ' + await sha256(full));
      if (!binary && st.size <= 64 * 1024 * 1024) {
        const text = fs.readFileSync(full, 'utf8');
        out.push('行数: ' + (text ? text.split(/\r?\n/).length : 0));
        out.push('字符数: ' + text.length);
        const preview = Math.max(0, Number(args.preview_lines == null ? 5 : args.preview_lines));
        if (preview > 0 && text) {
          const lines = text.split(/\r?\n/).slice(0, preview);
          out.push('预览:\n' + lines.map((x, i) => String(i + 1).padStart(3, ' ') + ' | ' + x).join('\n'));
        }
      }
      return { ok: true, output: out.join('\n') };
    } catch (e) {
      return { ok: false, output: '读取文件信息失败：' + e.message };
    }
  },
};
