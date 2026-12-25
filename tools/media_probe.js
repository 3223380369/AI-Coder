'use strict';

const fs = require('fs');
const path = require('path');
const media = require('../core/media');
const { inside } = require('./_common');

module.exports = {
  name: 'media_probe',
  description: '读取音视频的时长、分辨率、编码和有没有声音，不做转码。工作区外的文件也能读（只读）。',
  parameters: {
    type: 'object',
    properties: { path: { type: 'string', description: '音视频路径，工作区内相对路径或电脑上的绝对路径' } },
    required: ['path'],
  },
  async run(args, ctx) {
    const ws = path.resolve(ctx.workspace || '.');
    let p;
    try { p = inside(ws, String(args.path || ''), { allowOutside: true }); }
    catch (e) { return { ok: false, output: '路径不对：' + String(e && e.message || e) }; }
    if (!fs.existsSync(p)) return { ok: false, output: '文件不存在：' + String(args.path || '') };
    let info;
    try { info = await media.probe(p); }
    catch (e) { return { ok: false, output: '读取信息失败：' + String((e && e.message) || e) }; }
    if (!info || !info.ok) return { ok: false, output: '这个文件读不出时长，可能不是音视频或文件损坏：' + String(args.path || '') };
    const lines = [];
    lines.push('类型：' + (info.kind === 'video' ? '视频' : info.kind === 'audio' ? '音频' : '认不出'));
    lines.push('时长：' + Number(info.duration || 0).toFixed(2) + ' 秒');
    if (info.hasVideo) lines.push('画面：' + info.width + ' × ' + info.height + '，编码 ' + info.videoCodec);
    if (info.hasAudio) lines.push('声音：有，编码 ' + info.audioCodec);
    else lines.push('声音：没有音轨');
    lines.push('大小：' + (fs.statSync(p).size / 1024).toFixed(1) + ' KB');
    return { ok: true, output: lines.join('\n') };
  },
};
