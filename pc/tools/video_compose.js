'use strict';

const fs = require('fs');
const path = require('path');
const media = require('../core/media');
const { inside, run } = require('./_common');

module.exports = {
  name: 'video_compose',
  description: '用本地 ffmpeg 把多张图片按顺序合成 mp4，可叠加一段音频；支持设定每张停留秒数、画面尺寸、帧率。用于把分镜、商品图、截图做成视频。',
  parameters: {
    type: 'object',
    properties: {
      images: { type: 'array', items: { type: 'string' }, description: '工作区内图片路径，按顺序播放' },
      audio: { type: 'string', description: '可选背景音频路径' },
      out: { type: 'string', description: '输出 mp4 路径，默认 out/video.mp4' },
      duration: { type: 'number', description: '每张图片停留秒数，默认 3' },
      width: { type: 'integer', description: '画面宽，默认 1280' },
      height: { type: 'integer', description: '画面高，默认 720' },
      fps: { type: 'integer', description: '帧率，默认 30' },
    },
    required: ['images'],
  },
  async run(args, ctx) {
    if (!media.ffmpegPath || !fs.existsSync(media.ffmpegPath)) return { ok: false, output: '内置 ffmpeg 不可用' };
    const ws = path.resolve(ctx.workspace || '.');
    let out;
    try { out = inside(ws, args.out || 'out/video.mp4'); }
    catch (e) { return { ok: false, output: '输出路径必须在工作区内：' + String(args.out || '') }; }
    let imgs;
    // 素材图可以是电脑上任意位置的真实文件（只读），输出仍在工作区。
    try { imgs = (Array.isArray(args.images) ? args.images : [args.images]).filter(Boolean).map(p => inside(ws, p, { allowOutside: true })); }
    catch (e) { return { ok: false, output: '图片路径不对：' + String(e && e.message || e) }; }
    if (!imgs.length) return { ok: false, output: '至少给一张图片' };
    for (const f of imgs) if (!fs.existsSync(f)) return { ok: false, output: '图片不存在：' + f };
    let audio = '';
    if (args.audio) {
      try { audio = inside(ws, args.audio, { allowOutside: true }); }
      catch (e) { return { ok: false, output: '音频路径不对：' + String(e && e.message || e) }; }
    }
    if (audio && !fs.existsSync(audio)) return { ok: false, output: '音频不存在：' + audio };
    const settings = ctx.settings || {};
    const maxDur = Math.max(0, Number(settings.videoMaxDuration) || 0);
    const maxW = Math.max(0, Number(settings.videoMaxWidth) || 0);
    const maxH = Math.max(0, Number(settings.videoMaxHeight) || 0);
    const maxFps = Math.max(0, Number(settings.videoMaxFps) || 0);
    const dur = Math.max(0.5, Math.min(maxDur > 0 ? maxDur : Number.MAX_SAFE_INTEGER, Number(args.duration) || 3));
    const w = Math.max(64, Math.min(maxW > 0 ? maxW : 100000, Number(args.width) || 1280));
    const h = Math.max(64, Math.min(maxH > 0 ? maxH : 100000, Number(args.height) || 720));
    const fps = Math.max(1, Math.min(maxFps > 0 ? maxFps : 100000, Number(args.fps) || 30));
    fs.mkdirSync(path.dirname(out), { recursive: true });
    // 每张图先 loop 成 dur 秒的独立视频流，再用 concat 滤镜拼接。
    // 不能只依赖 concat demuxer 的 duration 行：图片 demuxer 只产生 1 帧，最终视频会短到 0.1 秒。
    const inputs = [];
    for (const f of imgs) inputs.push('-loop', '1', '-t', String(dur), '-i', f);
    if (audio) inputs.push('-i', audio);
    const scaled = imgs.map((_, i) => {
      const vf = 'scale=' + w + ':' + h + ':force_original_aspect_ratio=decrease,pad=' + w + ':' + h + ':(ow-iw)/2:(oh-ih)/2:color=black,setsar=1,fps=' + fps;
      return '[' + i + ':v]' + vf + '[v' + i + ']';
    });
    const outLabel = imgs.length === 1 ? '[v0]' : '[vout]';
    let filter = scaled.join(';');
    if (imgs.length > 1) {
      const labels = imgs.map((_, i) => '[v' + i + ']').join('');
      filter += ';' + labels + 'concat=n=' + imgs.length + ':v=1:a=0[vout]';
    }
    const a = ['-hide_banner', '-nostdin', '-y'].concat(inputs);
    a.push('-filter_complex', filter, '-map', outLabel, '-c:v', 'libx264', '-pix_fmt', 'yuv420p', '-movflags', '+faststart');
    if (audio) {
      // -shortest 会让视频被短旁白截断（用户要两分钟，TTS 只有二十秒时只剩二十秒）。
      // 旁白不够长时用 apad 补静音，再由 -t 精确收在要求的画面总时长。
      a.push('-map', String(imgs.length) + ':a', '-c:a', 'aac', '-af', 'apad');
    }
    a.push('-t', String(imgs.length * dur));
    a.push(out);
    const r = await run(media.ffmpegPath, a, { timeout: 30 * 60, cap: 16000 });
    if (!r.ok || !fs.existsSync(out)) return { ok: false, output: '合成失败：' + (r.stderr || r.error || '').split(/\r?\n/).slice(-6).join(' | ') };
    return { ok: true, output: '已生成 ' + path.relative(ws, out) + '（' + (fs.statSync(out).size / 1048576).toFixed(2) + ' MB，' + imgs.length + ' 张图，每张 ' + dur + ' 秒）' };
  },
};
