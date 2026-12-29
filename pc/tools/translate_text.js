'use strict';

const fs = require('fs');
const path = require('path');
const auxModel = require('../core/auxmodel');
const { inside } = require('./_common');

module.exports = {
  name: 'translate_text',
  description: '把文本或工作区文件翻译成目标语言。优先使用设置里独立选择的翻译模型，留空则回退主模型；只输出译文，保留代码/URL/数字。',
  parameters: {
    type: 'object',
    properties: {
      text: { type: 'string', description: '要翻译的文本' },
      path: { type: 'string', description: '或：工作区内的文本文件相对路径' },
      target: { type: 'string', description: '目标语言，默认简体中文' },
      engine: { type: 'string', enum: ['auto', 'translate', 'main'], description: 'auto=配了翻译模型就用它，否则主模型' },
      out: { type: 'string', description: '可选：把译文写入工作区文件' },
    },
  },
  async run(args, ctx) {
    const settings = ctx.settings || {};
    let text = String(args.text || '');
    if (!text && args.path) {
      try {
        const p = inside(ctx.workspace, String(args.path));
        text = fs.readFileSync(p, 'utf8');
      } catch (e) { return { ok: false, output: '读取文件失败：' + e.message }; }
    }
    if (!text.trim()) return { ok: false, output: '没有要翻译的文本' };
    const target = String(args.target || '简体中文').trim() || '简体中文';
    const engine = String(args.engine || settings.translateEngine || 'auto');
    const hasDedicated = !!String(settings.translateModel || '').trim();
    if (engine === 'translate' && !hasDedicated) return { ok: false, output: '已选择专用翻译模型，但设置里没有选择模型文件。' };
    let translated = '';
    try {
      if (hasDedicated && engine !== 'main') {
        translated = await auxModel.translateText(text, target, settings);
      } else {
        if (typeof ctx.complete !== 'function' || !ctx.base) throw new Error('没有可用的翻译模型，也没有主模型连接');
        translated = await ctx.complete(ctx.base, [
          { role: 'system', content: '你是专业翻译。只输出译文，不要解释、不要加引号；保留代码、URL、数字、专有名词和 Markdown 结构。' },
          { role: 'user', content: '把下面的内容翻译成' + target + '：\n\n' + text },
        ], Object.assign({}, settings, {
          // 用户设了翻译输出上限就按设置走（-1 = 不限）；没设（0）时按文本长度推算且不封顶。
          maxTokens: (() => {
            const raw = Number(settings.translateMaxTokens);
            if (Number.isFinite(raw) && raw < 0) return -1;
            if (Number.isFinite(raw) && raw > 0) return raw;
            return Math.max(256, text.length * 2);
          })(),
          deepThinking: false,
        }), ctx.signal);
      }
    } catch (e) {
      return { ok: false, output: '翻译失败：' + e.message };
    }
    translated = String(translated || '').trim();
    if (!translated) return { ok: false, output: '翻译模型没有输出正文' };
    let saved = '';
    if (args.out) {
      try {
        const p = inside(ctx.workspace, String(args.out));
        fs.mkdirSync(path.dirname(p), { recursive: true });
        fs.writeFileSync(p, translated, 'utf8');
        saved = '\n已写入：' + String(args.out);
      } catch (e) { return { ok: false, output: '写入失败：' + e.message }; }
    }
    return { ok: true, output: '引擎：' + (hasDedicated && engine !== 'main' ? '专用翻译模型' : '主模型') + saved + '\n\n' + translated };
  },
};
