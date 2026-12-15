'use strict';

const fs = require('fs');
const path = require('path');
const media = require('../core/media');

module.exports = {
  name: 'tts_file',
  description: '用 Windows 本地语音把文字合成音频并写入工作区，不联网。',
  parameters: {
    type: 'object',
    properties: {
      text: { type: 'string', description: '要朗读的文字' },
      path: { type: 'string', description: '输出相对路径，默认 tts.mp3' },
      voice: { type: 'string', description: '可选音色名' },
      rate: { type: 'number', description: '语速，默认 1' },
    },
    required: ['text'],
  },
  async run(args, ctx) {
    const ws = path.resolve(ctx.workspace);
    const out = path.resolve(ws, String(args.path || 'tts.mp3'));
    if (!out.startsWith(ws)) return { ok: false, output: '输出必须在工作区内' };
    fs.mkdirSync(path.dirname(out), { recursive: true });
    const r = await media.tts(String(args.text || ''), out, { voice: args.voice, rate: Number(args.rate) || 1, settings: ctx.settings });
    return { ok: true, output: '已生成 ' + path.relative(ws, out) + '\n引擎：' + (r && r.engine ? r.engine : '未知') + '\n大小：' + ((fs.statSync(out).size) / 1024).toFixed(1) + ' KB' };
  },
};
