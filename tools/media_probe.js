'use strict';

const path = require('path');
const media = require('../core/media');

module.exports = {
  name: 'media_probe',
  description: '读取工作区音视频的时长、分辨率、编码和是否有音轨，不做转码。',
  parameters: {
    type: 'object',
    properties: { path: { type: 'string', description: '工作区内的音视频相对路径' } },
    required: ['path'],
  },
  async run(args, ctx) {
    const ws = path.resolve(ctx.workspace);
    const p = path.resolve(ws, String(args.path || ''));
    if (!p.startsWith(ws)) return { ok: false, output: '只能读取工作区文件' };
    const info = await media.probe(p);
    return { ok: true, output: JSON.stringify(info, null, 2) };
  },
};
