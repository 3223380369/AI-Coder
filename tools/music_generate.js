'use strict';

const fs = require('fs');
const path = require('path');
const { inside } = require('./_common');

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
  description: '把文字描述生成音乐/歌曲并写入工作区。使用设置里的音乐生成 HTTP 服务（MusicGen / ACE-Step / 自建服务均可）；未配置时明确报错，不伪造音频。',
  parameters: {
    type: 'object',
    properties: {
      prompt: { type: 'string', description: '音乐描述：风格、情绪、乐器、人声/歌词要求' },
      path: { type: 'string', description: '输出路径，默认 out/music.mp3' },
      duration: { type: 'number', description: '时长秒数；0=交给模型/服务决定' },
      model: { type: 'string', description: '可选：覆盖设置里的音乐生成模型名' },
      format: { type: 'string', description: '输出格式 mp3/wav/flac/ogg/m4a' },
    },
    required: ['prompt'],
  },
  async run(args, ctx) {
    const settings = ctx.settings || {};
    const url = String(settings.musicGenUrl || '').trim();
    const prompt = String(args.prompt || '').trim();
    if (!prompt) return { ok: false, output: '音乐描述不能为空' };
    if (!/^https?:\/\//i.test(url)) {
      return { ok: false, output: '未配置音乐生成服务。请在「设置 → 专用模型」填写音乐生成 API 地址（MusicGen / ACE-Step / 自建服务）。' };
    }
    const ws = path.resolve(ctx.workspace || '.');
    const requested = args.path || 'out/music.mp3';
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
