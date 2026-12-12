'use strict';

const fs = require('fs');
const path = require('path');
const { inside } = require('./_common');

module.exports = {
  name: 'image_generate',
  description: '调用本机/自建的 Stable Diffusion WebUI API 文生图并保存到工作区。需要在设置里填图像生成服务 URL（例如 http://127.0.0.1:7860）；没有服务时不会假装生成。',
  parameters: {
    type: 'object',
    properties: {
      prompt: { type: 'string', description: '正向提示词' },
      negative: { type: 'string', description: '反向提示词' },
      out: { type: 'string', description: '输出路径，默认 out/image.png' },
      width: { type: 'integer', description: '宽，默认 512' },
      height: { type: 'integer', description: '高，默认 512' },
      steps: { type: 'integer', description: '采样步数，默认 20' },
      seed: { type: 'integer', description: '种子，-1 随机' },
      count: { type: 'integer', description: '生成张数，默认 1，最多 4' },
    },
    required: ['prompt'],
  },
  async run(args, ctx) {
    const settings = ctx.settings || {};
    const base = String(settings.imageApiUrl || '').trim().replace(/\/+$/, '');
    if (!/^https?:\/\//i.test(base)) return { ok: false, output: '未配置图像生成服务：在「设置 → 工具与动态参数」填 Stable Diffusion WebUI 的 http 地址（如 http://127.0.0.1:7860）' };
    const ws = path.resolve(ctx.workspace || '.');
    const out = inside(ws, args.out || 'out/image.png');
    const url = /\/sdapi\/v1\/txt2img$/.test(base) ? base : base + '/sdapi/v1/txt2img';
    const body = {
      prompt: String(args.prompt || ''),
      negative_prompt: String(args.negative || ''),
      width: Math.max(64, Math.min(2048, Number(args.width) || 512)),
      height: Math.max(64, Math.min(2048, Number(args.height) || 512)),
      steps: Math.max(1, Math.min(150, Number(args.steps) || 20)),
      seed: Number(args.seed) || -1,
      batch_size: Math.max(1, Math.min(4, Number(args.count) || 1)),
      sampler_name: settings.imageSampler || 'Euler a',
      cfg_scale: Number(settings.imageCfg) || 7,
    };
    if (settings.imageApiModel) body.override_settings = { sd_model_checkpoint: settings.imageApiModel };
    let res;
    try {
      res = await fetch(url, {
        method: 'POST',
        headers: Object.assign({ 'content-type': 'application/json' }, settings.imageApiKey ? { authorization: 'Bearer ' + settings.imageApiKey } : {}),
        body: JSON.stringify(body),
        signal: AbortSignal.timeout(10 * 60 * 1000),
      });
    } catch (e) { return { ok: false, output: '图像服务连接失败：' + e.message }; }
    if (!res.ok) {
      const t = await res.text().catch(() => '');
      return { ok: false, output: '图像服务 HTTP ' + res.status + '：' + t.slice(0, 300) };
    }
    const data = await res.json().catch(() => null);
    const imgs = data && Array.isArray(data.images) ? data.images : [];
    if (!imgs.length) return { ok: false, output: '图像服务没有返回 images 字段' };
    fs.mkdirSync(path.dirname(out), { recursive: true });
    const ext = path.extname(out) || '.png';
    const stem = out.slice(0, out.length - ext.length);
    const saved = [];
    imgs.slice(0, 4).forEach((b64, i) => {
      const raw = String(b64).replace(/^data:image\/\w+;base64,/, '');
      const file = i === 0 ? out : stem + '-' + (i + 1) + ext;
      fs.writeFileSync(file, Buffer.from(raw, 'base64'));
      saved.push(file);
    });
    return { ok: true, output: '已生成 ' + saved.length + ' 张：\n' + saved.map(f => path.relative(ws, f) + '（' + (fs.statSync(f).size / 1024).toFixed(1) + ' KB）').join('\n') };
  },
};
