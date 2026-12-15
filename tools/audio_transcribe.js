'use strict';

const fs = require('fs');
const path = require('path');
const media = require('../core/media');
const { inside } = require('./_common');

module.exports = {
  name: 'audio_transcribe',
  description: '用内置 sherpa-onnx / Paraformer 中文离线模型转写工作区音频或视频，返回全文、分段时间轴，并可另存 txt。不联网，不调用云端语音服务。',
  parameters: {
    type: 'object',
    properties: {
      path: { type: 'string', description: '工作区内的音频或视频相对路径' },
      save_to: { type: 'string', description: '可选：把完整转写另存为工作区 txt 路径' },
      max_chars: { type: 'integer', description: '返回给模型的文本上限；0=按工具输出预算，默认 120000' },
    },
    required: ['path'],
  },
  async run(args, ctx) {
    if (!ctx.workspace) return { ok: false, output: '没有工作区' };
    const rel = String(args.path || '');
    let full;
    try { full = inside(ctx.workspace, rel); } catch (e) { return { ok: false, output: e.message }; }
    let st;
    try { st = fs.statSync(full); } catch (_) { return { ok: false, output: '文件不存在：' + rel }; }
    if (!st.isFile()) return { ok: false, output: '不是文件：' + rel };
    try {
      const r = await media.transcribe(full, {});
      const text = String(r.text || '');
      if (!text) return { ok: false, output: '没有识别到语音内容；可能是纯音乐、无音轨或音量过低。' };
      let saved = '';
      if (args.save_to) {
        const out = inside(ctx.workspace, String(args.save_to));
        fs.mkdirSync(path.dirname(out), { recursive: true });
        fs.writeFileSync(out, text, 'utf8');
        saved = '\n已另存：' + String(args.save_to);
      }
      const capRaw = Number(args.max_chars);
      const cap = capRaw === 0 ? Number.MAX_SAFE_INTEGER : Math.max(1000, capRaw || Number(ctx.settings && ctx.settings.toolOutputCap) || 120000);
      const head = [
        '文件：' + rel,
        '时长：' + Number(r.duration || 0).toFixed(1) + ' 秒',
        '引擎：' + r.engine,
        '分段：' + (r.segments ? r.segments.length : 0) + ' 段',
        '耗时：' + Number(r.elapsedMs || 0) + ' ms',
      ].join('\n');
      const timeline = (r.segments || []).map(s => '[' + Number(s.start).toFixed(1) + 's - ' + Number(s.end).toFixed(1) + 's] ' + s.text).join('\n');
      const body = '全文:\n' + text + (timeline ? '\n\n时间轴:\n' + timeline : '');
      return {
        ok: true,
        output: head + saved + '\n\n' + body.slice(0, cap) + (body.length > cap ? '\n…（已截断 ' + (body.length - cap) + ' 字符）' : ''),
      };
    } catch (e) {
      return { ok: false, output: '转写失败：' + e.message };
    }
  },
};
