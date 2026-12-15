'use strict';

const fs = require('fs');
const path = require('path');
const os = require('os');
const media = require('../core/media');
const auxModel = require('../core/auxmodel');
const { inside } = require('./_common');

function tempWav() {
  const dir = path.join(os.tmpdir(), 'ai-coder-asr');
  fs.mkdirSync(dir, { recursive: true });
  return path.join(dir, 'asr-' + Date.now() + '-' + Math.random().toString(16).slice(2) + '.wav');
}

async function transcribeWithModel(full, ctx, engine) {
  const settings = ctx.settings || {};
  const dedicated = String(settings.asrModel || '').trim();
  const aux = String(settings.auxModel || '').trim();
  const role = engine === 'asr' || (engine === 'auto' && dedicated) ? 'asr' : (engine === 'aux' || (engine === 'auto' && !dedicated && aux) ? 'media' : '');
  if (!role) throw new Error('没有配置可用的语音专用模型');
  const wav = await media.decodeToWav(full);
  try {
    const data = fs.readFileSync(wav).toString('base64');
    const text = await auxModel.transcribeAudio(data, settings, 'audio/wav', role);
    return {
      text: String(text || '').trim(),
      segments: [],
      duration: 0,
      engine: role === 'asr' ? '专用语音模型' : '辅助多模态模型',
      model: path.basename(String(role === 'asr' ? settings.asrModel : settings.auxModel) || ''),
      elapsedMs: 0,
    };
  } finally {
    try { fs.unlinkSync(wav); } catch (_) {}
  }
}

async function translateText(text, target, ctx) {
  const settings = ctx.settings || {};
  const targetLang = String(target || '简体中文').trim() || '简体中文';
  if (String(settings.translateModel || '').trim() || String(settings.translateEngine || 'auto') === 'translate') {
    return auxModel.translateText(text, targetLang, settings);
  }
  if (typeof ctx.complete !== 'function' || !ctx.base) throw new Error('没有可用的翻译模型，也没有主模型连接');
  return ctx.complete(ctx.base, [
    { role: 'system', content: '你是专业翻译。只输出译文，不要解释；保留代码、URL、数字、专有名词和 Markdown 结构。' },
    { role: 'user', content: '把下面的内容翻译成' + targetLang + '：\n\n' + text },
  ], Object.assign({}, settings, { maxTokens: Math.max(256, Math.min(4096, String(text || '').length * 2)), deepThinking: false }), ctx.signal);
}

module.exports = {
  name: 'audio_transcribe',
  description: '转写工作区音频或视频，返回全文和分段时间轴；可指定引擎（auto/sherpa/asr/aux），也可直接翻译成目标语言。不联网，不调用云端语音服务。',
  parameters: {
    type: 'object',
    properties: {
      path: { type: 'string', description: '工作区内的音频或视频相对路径' },
      save_to: { type: 'string', description: '可选：把完整转写另存为工作区 txt 路径' },
      max_chars: { type: 'integer', description: '返回给模型的文本上限；0=按工具输出预算，默认 120000' },
      engine: { type: 'string', enum: ['auto', 'sherpa', 'asr', 'aux'], description: 'auto=配了专用语音模型就用它，否则 sherpa；asr=专用语音模型；aux=辅助多模态；sherpa=内置 Paraformer' },
      translate_to: { type: 'string', description: '可选：转写后翻译成该语言，例如 英文、日文、简体中文' },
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
    const settings = ctx.settings || {};
    const engine = String(args.engine || 'auto');
    try {
      let r;
      if (engine === 'asr' || engine === 'aux' || (engine === 'auto' && String(settings.asrModel || '').trim())) {
        r = await transcribeWithModel(full, ctx, engine === 'auto' ? 'asr' : engine);
      } else {
        r = await media.transcribe(full, {});
      }
      const text = String(r.text || '');
      if (!text) return { ok: false, output: '没有识别到语音内容；可能是纯音乐、无音轨或音量过低。' };
      let saved = '';
      if (args.save_to) {
        const out = inside(ctx.workspace, String(args.save_to));
        fs.mkdirSync(path.dirname(out), { recursive: true });
        fs.writeFileSync(out, text, 'utf8');
        saved = '\n已另存：' + String(args.save_to);
      }
      let translated = '';
      if (args.translate_to) {
        try {
          translated = await translateText(text, args.translate_to, ctx);
        } catch (e) {
          translated = '[翻译失败] ' + (e.message || e);
        }
      }
      const capRaw = Number(args.max_chars);
      const cap = capRaw === 0 ? Number.MAX_SAFE_INTEGER : Math.max(1000, capRaw || Number(settings.toolOutputCap) || 120000);
      const head = [
        '文件：' + rel,
        '时长：' + Number(r.duration || 0).toFixed(1) + ' 秒',
        '引擎：' + r.engine,
        '分段：' + (r.segments ? r.segments.length : 0) + ' 段',
        '耗时：' + Number(r.elapsedMs || 0) + ' ms',
      ].join('\n');
      const timeline = (r.segments || []).map(s => '[' + Number(s.start).toFixed(1) + 's - ' + Number(s.end).toFixed(1) + 's] ' + s.text).join('\n');
      const body = '全文:\n' + text + (timeline ? '\n\n时间轴:\n' + timeline : '');
      const tr = translated ? '\n\n翻译（' + String(args.translate_to) + '）:\n' + translated : '';
      return {
        ok: true,
        output: head + saved + '\n\n' + (body + tr).slice(0, cap) + (body.length + tr.length > cap ? '\n…（已截断 ' + (body.length + tr.length - cap) + ' 字符）' : ''),
      };
    } catch (e) {
      return { ok: false, output: '转写失败：' + e.message };
    }
  },
};
