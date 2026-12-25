'use strict';

const fs = require('fs');
const path = require('path');
const media = require('../core/media');
const { inside, run } = require('./_common');

module.exports = {
  name: 'video_edit',
  description: '本地视频处理：裁剪时间段、转封装/转码、抽单帧、分离音频。使用内置 ffmpeg，不上传。',
  parameters: {
    type: 'object',
    properties: {
      path: { type: 'string', description: '工作区内的视频路径' },
      mode: { type: 'string', enum: ['trim', 'convert', 'frame', 'audio'], description: '默认 trim' },
      out: { type: 'string', description: '输出路径；默认按 mode 生成' },
      start: { type: 'number', description: '开始秒数，默认 0' },
      end: { type: 'number', description: '结束秒数；trim 必填' },
      time: { type: 'number', description: '抽帧时间点秒数，默认 0' },
      fps: { type: 'integer', description: '输出帧率，可选' },
    },
    required: ['path', 'mode'],
  },
  async run(args, ctx) {
    if (!media.ffmpegPath || !fs.existsSync(media.ffmpegPath)) return { ok: false, output: '内置 ffmpeg 不可用' };
    const ws = path.resolve(ctx.workspace || '.');
    let src;
    try { src = inside(ws, args.path || '', { allowOutside: true }); }
    catch (e) { return { ok: false, output: '视频路径不对：' + String(e && e.message || e) }; }
    if (!fs.existsSync(src)) return { ok: false, output: '视频不存在：' + String(args.path || '') };
    const mode = String(args.mode || 'trim');
    const start = Math.max(0, Number(args.start) || 0);
    const end = Math.max(0, Number(args.end) || 0);
    const ext = path.extname(src);
    const defOut = mode === 'audio' ? 'out/audio.m4a' : mode === 'frame' ? 'out/frame.jpg' : 'out/video-' + mode + '.mp4';
    let out;
    try { out = inside(ws, args.out || defOut); }
    catch (e) { return { ok: false, output: '输出路径必须在工作区内：' + String(args.out || '') }; }
    fs.mkdirSync(path.dirname(out), { recursive: true });
    let a = ['-hide_banner', '-nostdin', '-y'];
    if (mode === 'frame') a.push('-ss', String(Math.max(0, Number(args.time) || 0)), '-i', src, '-frames:v', '1', '-q:v', '2', out);
    else if (mode === 'audio') a.push('-i', src, '-vn', '-c:a', 'aac', '-b:a', '192k', out);
    else if (mode === 'trim') {
      if (!end || end <= start) return { ok: false, output: 'trim 需要 end 且大于 start' };
      a.push('-ss', String(start), '-to', String(end), '-i', src, '-c:v', 'libx264', '-c:a', 'aac');
      if (args.fps) a.push('-r', String(Math.max(1, Math.min(60, Number(args.fps) || 30))));
      a.push('-movflags', '+faststart', out);
    } else {
      a.push('-i', src, '-c:v', 'libx264', '-c:a', 'aac');
      if (args.fps) a.push('-r', String(Math.max(1, Math.min(60, Number(args.fps) || 30))));
      a.push('-movflags', '+faststart', out);
    }
    const r = await run(media.ffmpegPath, a, { timeout: 30 * 60, cap: 16000 });
    if (!r.ok || !fs.existsSync(out)) return { ok: false, output: '处理失败：' + (r.stderr || r.error || '').split(/\r?\n/).slice(-6).join(' | ') };
    return { ok: true, output: '已生成 ' + path.relative(ws, out) + '（' + (fs.statSync(out).size / 1048576).toFixed(2) + ' MB）' };
  },
};
