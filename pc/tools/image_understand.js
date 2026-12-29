'use strict';

// 看图工具：让智能体能主动“看”工作区里的图片（截图、照片、图表、扫描件），
// 用本地视觉模型（专用视觉模型 → 辅助多模态模型），不联网、不上传。
const fs = require('fs');
const path = require('path');
const auxModel = require('../core/auxmodel');
const { inside } = require('./_common');

const MIME = {
  '.png': 'image/png', '.jpg': 'image/jpeg', '.jpeg': 'image/jpeg', '.webp': 'image/webp',
  '.gif': 'image/gif', '.bmp': 'image/bmp',
};

module.exports = {
  name: 'image_understand',
  description: '用本地视觉模型看一张图片：提取图中全部文字、说明界面/物体/布局和细节。看截图、照片、图表、扫描件时用它。工作区外的图片也能看（只读），不联网。',
  parameters: {
    type: 'object',
    properties: {
      path: { type: 'string', description: '图片路径，工作区内相对路径或电脑上的绝对路径' },
      prompt: { type: 'string', description: '可选：想问这张图什么；不填就做通用描述并逐字提取文字' },
      max_chars: { type: 'integer', description: '结果字符上限，0=按工具输出预算' },
    },
    required: ['path'],
  },
  async run(args, ctx) {
    const ws = path.resolve(ctx.workspace || '.');
    let full;
    try { full = inside(ws, String(args.path || ''), { allowOutside: true }); }
    catch (e) { return { ok: false, output: '图片路径不对：' + String(e && e.message || e) }; }
    if (!fs.existsSync(full)) return { ok: false, output: '图片不存在：' + String(args.path || '') };
    const ext = path.extname(full).toLowerCase();
    const mime = MIME[ext];
    if (!mime) return { ok: false, output: '这个格式看不了：' + ext + '。支持 png、jpg、jpeg、webp、gif、bmp。' };
    const settings = ctx.settings || {};
    const hasVision = String(settings.visionModel || '').trim();
    const hasAux = String(settings.auxModel || '').trim();
    const hasMainProj = String(settings.mmproj || '').trim();
    if (!hasVision && !hasAux) {
      return { ok: false, output: '还没有可用的看图模型：请在「设置 → 专用模型」选择视觉模型，或先配置辅助多模态模型' + (hasMainProj ? '（主模型的 mmproj 只能看聊天里贴的图，这里需要专用视觉或辅助多模态模型）。' : '。') };
    }
    let data;
    try { data = fs.readFileSync(full).toString('base64'); }
    catch (e) { return { ok: false, output: '图片读不出来：' + String((e && e.message) || e) }; }
    try {
      const text = await auxModel.describeImage(data, settings, args.prompt);
      const capRaw = Number(args.max_chars);
      const cap = capRaw === 0 ? Number.MAX_SAFE_INTEGER : Math.max(500, capRaw || Number(settings.toolOutputCap) || 120000);
      const who = hasVision ? '专用视觉模型' : '辅助多模态模型';
      return {
        ok: true,
        output: '图片：' + String(args.path || '') + '\n引擎：本地 ' + who + '\n\n' + String(text || '').slice(0, cap),
      };
    } catch (e) {
      return { ok: false, output: '看图失败：' + String((e && e.message) || e) };
    }
  },
};
