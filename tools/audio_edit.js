'use strict';

const fs = require('fs');
const path = require('path');
const media = require('../core/media');
const { inside, run } = require('./_common');

function codec(ext) {
  return ({ '.mp3': 'libmp3lame', '.wav': 'pcm_s16le', '.m4a': 'aac', '.aac': 'aac', '.flac': 'flac', '.ogg': 'libvorbis', '.opus': 'libopus' })[ext] || 'aac';
}
function quote(p) { return String(p).replace(/\\/g, '/').replace(/'/g, "'\\''"); }

module.exports = {
  name: 'audio_edit',
  description: '本地音频处理：转格式、裁剪时间段、多段合并。使用内置 ffmpeg；文字转语音用 tts_file。',
  parameters: {
    type: 'object',
    properties: {
      mode: { type: 'string', enum: ['convert', 'trim', 'merge'], description: '默认 convert' },
      path: { type: 'string', description: 'convert/trim 的输入音频' },
      paths: { type: 'array', items: { type: 'string' }, description: 'merge 的输入音频列表' },
      out: { type: 'string', description: '输出路径，扩展名决定编码；默认 out/audio.m4a' },
      start: { type: 'number', description: 'trim 开始秒数，默认 0' },
      end: { type: 'number', description: 'trim 结束秒数' },
      bitrate: { type: 'string', description: '码率，如 128k，默认 192k' },
    },
  },
  async run(args, ctx) {
    if (!media.ffmpegPath || !fs.existsSync(media.ffmpegPath)) return { ok: false, output: '内置 ffmpeg 不可用' };
    const ws = path.resolve(ctx.workspace || '.');
    const mode = String(args.mode || 'convert');
    let out;
    try { out = inside(ws, args.out || 'out/audio.m4a'); }
    catch (e) { return { ok: false, output: '输出路径必须在工作区内：' + String(args.out || '') }; }
    fs.mkdirSync(path.dirname(out), { recursive: true });
    const bitrate = String(args.bitrate || '192k');
    const ext = path.extname(out).toLowerCase();
    const ac = codec(ext);
    let a;
    if (mode === 'merge') {
      // 合并的素材允许工作区外的绝对路径（只读），输出仍限定在工作区。
      let files;
      try { files = (Array.isArray(args.paths) ? args.paths : []).map(p => inside(ws, p, { allowOutside: true })); }
      catch (e) { return { ok: false, output: '素材路径不对：' + String(e && e.message || e) }; }
      if (files.length < 2) return { ok: false, output: 'merge 至少需要两段音频' };
      for (const f of files) if (!fs.existsSync(f)) return { ok: false, output: '音频不存在：' + f };
      const tmp = path.join(ws, 'tmp');
      fs.mkdirSync(tmp, { recursive: true });
      const list = path.join(tmp, 'audio-' + Date.now() + '.txt');
      fs.writeFileSync(list, files.map(f => "file '" + quote(f) + "'").join('\n'), 'utf8');
      a = ['-hide_banner', '-nostdin', '-y', '-f', 'concat', '-safe', '0', '-i', list, '-c:a', ac, '-b:a', bitrate, out];
      const r = await run(media.ffmpegPath, a, { timeout: 30 * 60, cap: 12000 });
      try { fs.unlinkSync(list); } catch (_) {}
      if (!r.ok || !fs.existsSync(out)) return { ok: false, output: '合并失败：' + (r.stderr || r.error || '').split(/\r?\n/).slice(-5).join(' | ') };
    } else {
      let src;
      try { src = inside(ws, args.path || '', { allowOutside: true }); }
      catch (e) { return { ok: false, output: '音频路径不对：' + String(e && e.message || e) }; }
      try { fs.statSync(src); } catch (e) { return { ok: false, output: '音频不存在：' + String(args.path || '') }; }
      a = ['-hide_banner', '-nostdin', '-y'];
      if (mode === 'trim') {
        const start = Math.max(0, Number(args.start) || 0);
        const end = Math.max(0, Number(args.end) || 0);
        if (!end || end <= start) return { ok: false, output: 'trim 需要 end 且大于 start' };
        a.push('-ss', String(start), '-to', String(end));
      }
      a.push('-i', src, '-vn', '-c:a', ac, '-b:a', bitrate, out);
      const r = await run(media.ffmpegPath, a, { timeout: 30 * 60, cap: 12000 });
      if (!r.ok || !fs.existsSync(out)) return { ok: false, output: '处理失败：' + (r.stderr || r.error || '').split(/\r?\n/).slice(-5).join(' | ') };
    }
    return { ok: true, output: '已生成 ' + path.relative(ws, out) + '（' + (fs.statSync(out).size / 1024).toFixed(1) + ' KB）' };
  },
};
