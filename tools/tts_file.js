'use strict';

const fs = require('fs');
const path = require('path');
const media = require('../core/media');

module.exports = {
  name: 'tts_file',
  description: '用本地 Qwen3-TTS（audio.cpp）把文字合成音频并写入工作区；没有本地模型时按设置回退 TTS API 或 Windows 语音，不联网也可用。',
  parameters: {
    type: 'object',
    properties: {
      text: { type: 'string', description: '要朗读的文字' },
      path: { type: 'string', description: '输出相对路径，默认 tts.mp3' },
      voice: { type: 'string', description: '可选音色：serena / vivian / uncle_fu / dylan / eric / ono_anna / sohee / ryan / aiden' },
      rate: { type: 'number', description: '语速，默认 1' },
      voiceRef: { type: 'string', description: '可选参考音频路径（本地路径或工作区相对路径），用于声音克隆' },
      referenceText: { type: 'string', description: '可选参考音频对应文本，用于声音克隆' },
    },
    required: ['text'],
  },
  async run(args, ctx) {
    const ws = path.resolve(ctx.workspace);
    const out = path.resolve(ws, String(args.path || 'tts.mp3'));
    if (!out.startsWith(ws)) return { ok: false, output: '输出必须在工作区内' };
    fs.mkdirSync(path.dirname(out), { recursive: true });
    const refAudio = String(args.voiceRef || '').trim() ? path.resolve(ws, String(args.voiceRef).trim()) : '';
    let r;
    // 空文本、超字数、引擎不可用这类都是常规失败，按 ok:false 返回，别让上层显示成“工具失败”。
    try {
      r = await media.tts(String(args.text || ''), out, { voice: args.voice, rate: Number(args.rate) || 1, voiceRef: refAudio, refText: args.referenceText, settings: ctx.settings });
    } catch (e) {
      return { ok: false, output: String((e && e.message) || e) };
    }
    // 引擎统一输出 WAV，即使用户给的是 .mp3 这个名字，也要按真实产物统计大小。
    const real = (r && r.file) || out;
    const rel = path.relative(ws, real).replace(/\\/g, '/');
    return { ok: true, files: [rel], output: '已生成 ' + rel + '\n引擎：' + (r && r.engine ? r.engine : '未知') + '\n大小：' + ((fs.statSync(real).size) / 1024).toFixed(1) + ' KB' };
  },
};
