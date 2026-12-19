'use strict';

const fs = require('fs');
const path = require('path');
const { inside } = require('./_common');
const audio = require('../core/audio-engine');
const musicService = require('../core/music-service');

function extFor(format, contentType) {
  const f = String(format || '').replace(/^\./, '').toLowerCase();
  if (['mp3', 'wav', 'flac', 'ogg', 'opus', 'm4a', 'aac'].includes(f)) return '.' + f;
  const ct = String(contentType || '').toLowerCase();
  if (ct.includes('wav')) return '.wav';
  if (ct.includes('flac')) return '.flac';
  if (ct.includes('ogg')) return '.ogg';
  if (ct.includes('mp4') || ct.includes('m4a')) return '.m4a';
  return '.mp3';
}

module.exports = {
  name: 'music_generate',
  description: '把文字描述生成音乐/歌曲并写入工作区。优先使用本地 audio.cpp（ACE Music / ACE-Step 等 GGUF），也可用设置里的 HTTP 服务（MusicGen / ACE-Step / 自建）；都不就绪时明确报错，不伪造音频。',
  parameters: {
    type: 'object',
    properties: {
      prompt: { type: 'string', description: '音乐描述：风格、情绪、乐器、人声/歌词要求' },
      lyrics: { type: 'string', description: '可选，歌词；留空为纯音乐' },
      path: { type: 'string', description: '输出路径，默认 out/music.wav' },
      duration: { type: 'number', description: '时长秒数；0=交给模型/服务决定' },
      steps: { type: 'integer', description: '可选，扩散步数；0=模型默认' },
      threads: { type: 'integer', description: '可选，CPU 线程数；0=设置值' },
      family: { type: 'string', description: '可选，本地 audio.cpp 模型家族，如 ace_music、ace_step、stable_audio' },
      model: { type: 'string', description: '可选：覆盖设置里的音乐生成模型名' },
      format: { type: 'string', description: '输出格式 wav/mp3/flac/ogg/m4a；本地引擎先出 wav，能转换时再转' },
    },
    required: ['prompt'],
  },
  async run(args, ctx) {
    const settings = ctx.settings || {};
    const engine = String(settings.musicGenEngine || 'auto');
    const local = audio.status(settings);
    if (local.ready && (engine === 'auto' || engine === 'local' || engine === 'audiocpp')) {
      return audio.run(settings, args, ctx);
    }
    if (engine === 'audiocpp' || (engine === 'local' && !musicService.configured(settings))) {
      return { ok: false, output: '本地 audio.cpp 引擎未就绪：' + (local.reason || '请先在设置中选择运行时和模型') };
    }
    const py = musicService.status(settings);
    if ((engine === 'auto' || engine === 'local' || engine === 'python') && py.ready) {
      try {
        await musicService.ensureService(settings);
        const requested = String(args.path || 'out/music.wav').replace(/\.(mp3|m4a|flac|ogg)$/i, '.wav');
        const ws = path.resolve(ctx.workspace || '.');
        const outPath = path.join(ws, requested);
        fs.mkdirSync(path.dirname(outPath), { recursive: true });
        const r = await musicService.generate(settings, args);
        fs.writeFileSync(outPath, r.data);
        const seconds = Number(r.headers['x-duration'] || 0);
        const elapsed = Number(r.headers['x-elapsed'] || 0);
        return {
          ok: true,
          files: [path.relative(ws, outPath)],
          output: '本地 MusicGen 已生成：' + path.relative(ws, outPath) + '\n模型：' + py.modelDir + '\n音频时长：' + seconds.toFixed(2) + ' 秒\n生成耗时：' + elapsed.toFixed(1) + ' 秒\n大小：' + (r.data.length / 1024 / 1024).toFixed(2) + ' MB',
          meta: { engine: 'musicgen', seconds, elapsed },
        };
      } catch (err) {
        return { ok: false, output: '本地 MusicGen 生成失败：' + ((err && err.message) || String(err)) };
      }
    }
    if (engine === 'python') {
      return { ok: false, output: '本地 MusicGen 未就绪：' + (py.reason || '请先配置 Python 和模型目录') };
    }
    if (engine === 'local') {
      return { ok: false, output: '本地音乐引擎未就绪：' + (local.reason || py.reason || '请先配置运行时或模型') };
    }
    const url = String(settings.musicGenUrl || '').trim();
    const prompt = String(args.prompt || '').trim();
    if (!prompt) return { ok: false, output: '音乐描述不能为空' };
    if (!/^https?:\/\//i.test(url)) {
      return { ok: false, output: '未配置音乐生成服务。请在「设置 → 专用模型」填写音乐生成 API 地址（MusicGen / ACE-Step / 自建服务）。' };
    }
    const ws = path.resolve(ctx.workspace || '.');
    const requested = args.path || 'out/music.wav';
    const out = inside(ws, requested);
    const format = String(args.format || settings.musicGenFormat || path.extname(out).replace('.', '') || 'mp3');
    const timeoutMs = Math.max(5000, (Number(settings.musicGenTimeoutSec) || 180) * 1000);
    const body = {
      model: String(args.model || settings.musicGenModel || '').trim() || undefined,
      prompt,
      duration: Number(args.duration) > 0 ? Number(args.duration) : undefined,
      format,
    };
    Object.keys(body).forEach(k => { if (body[k] === undefined) delete body[k]; });
    let res;
    try {
      res = await fetch(url, {
        method: 'POST',
        headers: Object.assign({ 'content-type': 'application/json' }, settings.musicGenKey ? { authorization: 'Bearer ' + settings.musicGenKey } : {}),
        body: JSON.stringify(body),
        signal: AbortSignal.timeout(timeoutMs),
      });
    } catch (e) { return { ok: false, output: '音乐服务连接失败：' + e.message }; }
    if (!res.ok) {
      const t = await res.text().catch(() => '');
      return { ok: false, output: '音乐服务 HTTP ' + res.status + '：' + t.slice(0, 300) };
    }
    const ct = String(res.headers.get('content-type') || '').toLowerCase();
    let buf = null;
    if (ct.includes('application/json')) {
      const j = await res.json().catch(() => null);
      const b64 = j && (j.audio_base64 || j.audio || j.data || (j.data && j.data.audio));
      if (typeof b64 === 'string' && b64.length > 32) buf = Buffer.from(b64.replace(/^data:[^,]*,/, ''), 'base64');
      else if (j && typeof j.url === 'string' && /^https?:\/\//i.test(j.url)) {
        const r2 = await fetch(j.url, { signal: AbortSignal.timeout(timeoutMs) });
        if (!r2.ok) return { ok: false, output: '音乐下载 HTTP ' + r2.status };
        buf = Buffer.from(await r2.arrayBuffer());
      }
    } else {
      buf = Buffer.from(await res.arrayBuffer());
    }
    if (!buf || buf.length < 64) return { ok: false, output: '音乐服务没有返回有效音频' };
    const ext = extFor(format, ct);
    const finalOut = path.extname(out) ? out : out + ext;
    fs.mkdirSync(path.dirname(finalOut), { recursive: true });
    fs.writeFileSync(finalOut, buf);
    return {
      ok: true,
      files: [path.relative(ws, finalOut)],
      output: '已生成音乐：' + path.relative(ws, finalOut) + '\n模型：' + (body.model || '服务默认') + '\n大小：' + (buf.length / 1024).toFixed(1) + ' KB',
    };
  },
};
