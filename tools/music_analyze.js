'use strict';

const fs = require('fs');
const path = require('path');
const media = require('../core/media');
const auxModel = require('../core/auxmodel');
const { inside } = require('./_common');

module.exports = {
  name: 'music_analyze',
  description: '用本地专用音乐理解模型（留空则复用辅助多模态模型）分析工作区音频/视频：曲风、情绪、节奏、乐器、人声和可听清歌词；不联网，不编造听不清的内容。',
  parameters: {
    type: 'object',
    properties: {
      path: { type: 'string', description: '工作区内的音频或视频相对路径' },
      prompt: { type: 'string', description: '可选：自定义分析重点' },
      max_chars: { type: 'integer', description: '结果字符上限，0=工具输出预算' },
    },
    required: ['path'],
  },
  async run(args, ctx) {
    if (!ctx.workspace) return { ok: false, output: '没有工作区' };
    const rel = String(args.path || '');
    let full;
    try { full = inside(ctx.workspace, rel, { allowOutside: true }); } catch (e) { return { ok: false, output: e.message }; }
    if (!fs.existsSync(full)) return { ok: false, output: '文件不存在：' + rel };
    const settings = ctx.settings || {};
    const engine = String(settings.musicEngine || 'auto');
    const dedicated = String(settings.musicModel || '').trim();
    const role = engine === 'aux' ? 'media' : (engine === 'music' || (engine === 'auto' && dedicated) ? 'music' : 'media');
    if (!dedicated && !String(settings.auxModel || '').trim()) {
      return { ok: false, output: '没有可用的音乐理解模型：请在「设置 → 专用模型」选择音乐理解模型，或先配置辅助多模态模型。' };
    }
    let wav = '';
    try {
      wav = await media.decodeToWav(full);
      const data = fs.readFileSync(wav).toString('base64');
      const text = await auxModel.analyzeMusic(data, settings, 'audio/wav', args.prompt, role);
      const capRaw = Number(args.max_chars);
      const cap = capRaw === 0 ? Number.MAX_SAFE_INTEGER : Math.max(1000, capRaw || Number(settings.toolOutputCap) || 120000);
      return {
        ok: true,
        output: '文件：' + rel + '\n引擎：' + (role === 'music' ? '专用音乐理解模型' : '辅助多模态模型') + '\n\n' + String(text || '').slice(0, cap),
      };
    } catch (e) {
      return { ok: false, output: '音乐分析失败：' + e.message };
    } finally {
      if (wav) { try { fs.unlinkSync(wav); } catch (_) {} }
    }
  },
};
