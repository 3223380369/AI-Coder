'use strict';

const fs = require('fs');
const path = require('path');
const media = require('../core/media');
const { inside, run } = require('./_common');

module.exports = {
  name: 'image_edit',
  description: '本地图片处理：缩放、裁剪、旋转、转格式（png/jpg/webp）、质量压缩。使用内置 ffmpeg，不联网。',
  parameters: {
    type: 'object',
    properties: {
      path: { type: 'string', description: '工作区内的图片路径' },
      out: { type: 'string', description: '输出路径（扩展名决定格式），默认 out/image.png' },
      mode: { type: 'string', enum: ['resize', 'crop', 'rotate', 'convert'], description: '默认 resize' },
      width: { type: 'integer', description: '目标宽；只填宽则等比' },
      height: { type: 'integer', description: '目标高；只填高则等比' },
      x: { type: 'integer', description: '裁剪起点 x，默认 0' },
      y: { type: 'integer', description: '裁剪起点 y，默认 0' },
      angle: { type: 'integer', description: '旋转角度 90/180/270，默认 90' },
      quality: { type: 'integer', description: 'jpg/webp 质量 1-100，默认 85' },
    },
    required: ['path'],
  },
  async run(args, ctx) {
    if (!media.ffmpegPath || !fs.existsSync(media.ffmpegPath)) return { ok: false, output: '内置 ffmpeg 不可用' };
    const ws = path.resolve(ctx.workspace || '.');
    // 源图允许工作区外的绝对路径（只读），输出仍然限定在工作区内。
    let src;
    try { src = inside(ws, args.path || '', { allowOutside: true }); }
    catch (e) { return { ok: false, output: '源图路径不对：' + String(e && e.message || e) }; }
    let out;
    try { out = inside(ws, args.out || 'out/image.png'); }
    catch (e) { return { ok: false, output: '输出路径必须在工作区内：' + String(args.out || '') }; }
    try { fs.statSync(src); } catch (e) { return { ok: false, output: '图片不存在：' + String(args.path || '') }; }
    fs.mkdirSync(path.dirname(out), { recursive: true });
    const mode = String(args.mode || 'resize');
    const w = Math.max(0, Number(args.width) || 0);
    const h = Math.max(0, Number(args.height) || 0);
    const argsF = ['-hide_banner', '-nostdin', '-y', '-i', src];
    let vf = '';
    if (mode === 'resize') {
      if (w && h) vf = 'scale=' + w + ':' + h;
      else if (w) vf = 'scale=' + w + ':-2';
      else if (h) vf = 'scale=-2:' + h;
      else return { ok: false, output: 'resize 需要 width 或 height' };
    } else if (mode === 'crop') {
      if (!w || !h) return { ok: false, output: 'crop 需要 width 和 height' };
      vf = 'crop=' + w + ':' + h + ':' + (Number(args.x) || 0) + ':' + (Number(args.y) || 0);
    } else if (mode === 'rotate') {
      const a = Number(args.angle) || 90;
      if (a === 90) vf = 'transpose=1';
      else if (a === 180) vf = 'hflip,vflip';
      else if (a === 270) vf = 'transpose=2';
      else return { ok: false, output: 'angle 只支持 90/180/270' };
    }
    if (vf) argsF.push('-vf', vf);
    const ext = path.extname(out).toLowerCase();
    const q = Math.max(1, Math.min(100, Number(args.quality) || 85));
    if (ext === '.jpg' || ext === '.jpeg') argsF.push('-q:v', String(Math.max(1, Math.round(31 - q * 0.3))));
    else if (ext === '.webp') argsF.push('-quality', String(q));
    argsF.push(out);
    const r = await run(media.ffmpegPath, argsF, { timeout: 120, cap: 12000 });
    if (!r.ok || !fs.existsSync(out)) return { ok: false, output: '图片处理失败：' + (r.stderr || r.error || '').split(/\r?\n/).slice(-4).join(' | ') };
    return { ok: true, output: '已生成 ' + path.relative(ws, out) + '（' + (fs.statSync(out).size / 1024).toFixed(1) + ' KB）' };
  },
};
