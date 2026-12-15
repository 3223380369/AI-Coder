'use strict';

const fs = require('fs');
const path = require('path');
const { inside } = require('./_common');

function extFor(contentType, requested) {
  const ct = String(contentType || '').toLowerCase();
  if (ct.includes('png')) return '.png';
  if (ct.includes('webp')) return '.webp';
  if (ct.includes('jpeg') || ct.includes('jpg')) return '.jpg';
  return requested || '.png';
}

function escapeXml(s) {
  return String(s).replace(/[<>&'"]/g, c => ({ '<': '&lt;', '>': '&gt;', '&': '&amp;', "'": '&apos;', '"': '&quot;' }[c]));
}

function wrapText(text, lineChars) {
  const chars = Array.from(String(text || '').trim() || 'AI 码匠');
  const lines = [];
  for (let i = 0; i < chars.length && lines.length < 8; i += lineChars) lines.push(chars.slice(i, i + lineChars).join(''));
  return lines;
}

// 在线服务不可用时仍产出一张可打开的本地示意图，并在结果里明确标注“降级”，避免工具直接失败。
function writeLocalFallback(out, prompt, width, height) {
  const stem = out.slice(0, out.length - (path.extname(out) || '').length);
  const safeW = Math.max(64, Math.min(2048, Math.round(width)));
  const safeH = Math.max(64, Math.min(2048, Math.round(height)));
  const lines = wrapText(prompt, Math.max(10, Math.round(safeW / 42)));
  const lineHeight = Math.round(Math.max(20, Math.min(48, safeH / 18)));
  const fontSize = Math.round(lineHeight * 0.72);
  const startY = Math.round(safeH / 2 - (lines.length - 1) * lineHeight / 2);
  const text = lines.map((l, i) => '<text x="' + Math.round(safeW / 2) + '" y="' + (startY + i * lineHeight) + '" font-family="Microsoft YaHei, sans-serif" font-size="' + fontSize + '" fill="#eaf2ff" text-anchor="middle">' + escapeXml(l) + '</text>').join('');
  const svg = '<svg xmlns="http://www.w3.org/2000/svg" width="' + safeW + '" height="' + safeH + '" viewBox="0 0 ' + safeW + ' ' + safeH + '">'
    + '<defs><linearGradient id="g" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="#16305e"/><stop offset="1" stop-color="#0a7d78"/></linearGradient></defs>'
    + '<rect width="100%" height="100%" fill="url(#g)"/>'
    + '<text x="50%" y="' + Math.round(safeH * 0.22) + '" font-family="Microsoft YaHei, sans-serif" font-size="' + Math.round(fontSize * 1.3) + '" font-weight="bold" fill="#ffffff" text-anchor="middle">AI 码匠</text>'
    + '<text x="50%" y="' + Math.round(safeH * 0.33) + '" font-family="Microsoft YaHei, sans-serif" font-size="' + Math.round(fontSize * 0.72) + '" fill="#b9d8ff" text-anchor="middle">本地降级示意图 · 在线图像服务不可用</text>'
    + text + '</svg>';
  try {
    const { nativeImage } = require('electron');
    const img = nativeImage.createFromDataURL('data:image/svg+xml;base64,' + Buffer.from(svg).toString('base64'));
    if (img && !img.isEmpty()) {
      const png = img.toPNG();
      if (png && png.length) { fs.writeFileSync(out, png); return out; }
    }
  } catch (_) {}
  const svgFile = stem + '.svg';
  fs.writeFileSync(svgFile, svg, 'utf8');
  return svgFile;
}


module.exports = {
  name: 'image_generate',
  description: '文生图并保存到工作区。优先调用设置里的 Stable Diffusion WebUI；未配置本地服务时，可按设置使用免密在线生成（image.pollinations.ai，提示词会发送到该服务）。',
  parameters: {
    type: 'object',
    properties: {
      prompt: { type: 'string', description: '正向提示词' },
      negative: { type: 'string', description: '反向提示词（仅 SD WebUI 生效）' },
      out: { type: 'string', description: '输出路径，默认 out/image.png' },
      width: { type: 'integer', description: '宽，默认 512' },
      height: { type: 'integer', description: '高，默认 512' },
      steps: { type: 'integer', description: '采样步数，默认 20（仅 SD WebUI）' },
      seed: { type: 'integer', description: '种子，-1 随机' },
      count: { type: 'integer', description: '生成张数，默认 1，最多 4' },
      model: { type: 'string', description: '在线生成模型，默认 flux；SD WebUI 下忽略' },
    },
    required: ['prompt'],
  },
  async run(args, ctx) {
    const settings = ctx.settings || {};
    const prompt = String(args.prompt || '').trim();
    if (!prompt) return { ok: false, output: '提示词不能为空' };
    const base = String(settings.imageApiUrl || '').trim().replace(/\/+$/, '');
    const engine = String(settings.imageEngine || 'auto');
    const useLocal = (engine === 'auto' || engine === 'sdwebui') && /^https?:\/\//i.test(base);
    const useFallback = (engine === 'auto' || engine === 'pollinations') && !useLocal && settings.imageFallback !== false;
    if (!useLocal && !useFallback) {
      return { ok: false, output: '未配置可用的图片生成引擎。请在「设置 → 专用模型」选择 SD WebUI、Pollinations 或配置自己的图像 API。' };
    }
    const ws = path.resolve(ctx.workspace || '.');
    const out = inside(ws, args.out || 'out/image.png');
    const maxSide = Math.max(0, Number(settings.imageMaxSide) || 0);
    const maxCount = Math.max(1, Number(settings.imageMaxCount) || 1);
    const maxSteps = Math.max(1, Number(settings.imageMaxSteps) || 1);
    let width = Math.max(64, Number(args.width) || 512);
    let height = Math.max(64, Number(args.height) || 512);
    if (maxSide > 0) { width = Math.min(width, maxSide); height = Math.min(height, maxSide); }
    const count = Math.min(maxCount, Math.max(1, Number(args.count) || 1));
    const seed = Number(args.seed);
    fs.mkdirSync(path.dirname(out), { recursive: true });

    if (useLocal) {
      const url = /\/sdapi\/v1\/txt2img$/.test(base) ? base : base + '/sdapi/v1/txt2img';
      const body = {
        prompt,
        negative_prompt: String(args.negative || ''),
        width,
        height,
        steps: Math.min(maxSteps, Math.max(1, Number(args.steps) || 20)),
        seed: Number.isFinite(seed) ? seed : -1,
        batch_size: count,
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
      const ext = path.extname(out) || '.png';
      const stem = out.slice(0, out.length - ext.length);
      const saved = [];
      imgs.slice(0, count).forEach((b64, i) => {
        const raw = String(b64).replace(/^data:image\/\w+;base64,/, '');
        const file = i === 0 ? out : stem + '-' + (i + 1) + ext;
        fs.writeFileSync(file, Buffer.from(raw, 'base64'));
        saved.push(file);
      });
      return {
        ok: true,
        files: saved.map(f => path.relative(ws, f)),
        output: '已生成 ' + saved.length + ' 张：\n' + saved.map(f => path.relative(ws, f) + '（' + (fs.statSync(f).size / 1024).toFixed(1) + ' KB）').join('\n'),
      };
    }

    const model = String(args.model || settings.imageFallbackModel || 'flux').trim() || 'flux';
    let finalPrompt = prompt;
    // Pollinations 的 flux 对中文提示词经常跑偏；有本地模型时先让模型转成英文提示词。
    if (/[\u3400-\u9fff]/.test(finalPrompt) && typeof ctx.complete === 'function' && ctx.base) {
      try {
        const tr = await ctx.complete(ctx.base, [
          { role: 'system', content: 'Translate the user image prompt into concise English for an image generator. Output only the English prompt, no explanation.' },
          { role: 'user', content: finalPrompt },
        ], Object.assign({}, settings, { maxTokens: 256, deepThinking: false }), ctx.signal);
        if (tr && /[A-Za-z]/.test(tr)) finalPrompt = String(tr).trim().replace(/^["'`]+|["'`]+$/g, '');
      } catch (_) {}
    }
    const requestedExt = path.extname(out) || '.png';
    const stem = out.slice(0, out.length - requestedExt.length);
    const key = String(settings.imageFallbackKey || '').trim();
    const n = key ? count : 1;
    const saved = [];
    const onlineTimeout = Math.max(10, Number(settings.imageTimeoutSec) || 90) * 1000;
    const urlsFor = (i) => {
      const s = Number.isFinite(seed) && seed >= 0 ? seed + i : Math.floor(Math.random() * 2147483647);
      const base = 'https://image.pollinations.ai/prompt/' + encodeURIComponent(finalPrompt.slice(0, 2000))
        + '?width=' + width + '&height=' + height + '&seed=' + s + '&nologo=true';
      return [
        base + '&model=' + encodeURIComponent(model),
        base,
      ];
    };
    let lastError = '';
    for (let i = 0; i < n; i++) {
      let res = null;
      for (const url of urlsFor(i)) {
        try {
          res = await fetch(url, { headers: key ? { authorization: 'Bearer ' + key } : {}, signal: AbortSignal.timeout(onlineTimeout) });
          if (res.ok) break;
          const t = await res.text().catch(() => '');
          lastError = 'HTTP ' + res.status + '：' + t.slice(0, 200);
        } catch (e) {
          lastError = '连接失败：' + e.message;
          res = null;
        }
      }
      if (!res || !res.ok) break;
      const ext = extFor(res.headers.get('content-type'), requestedExt);
      const file = i === 0 ? stem + ext : stem + '-' + (i + 1) + ext;
      const buf = Buffer.from(await res.arrayBuffer());
      if (buf.length < 32) break;
      fs.writeFileSync(file, buf);
      saved.push(file);
    }
    if (!saved.length) {
      const fallbackFile = writeLocalFallback(out, prompt, width, height);
      return {
        ok: true,
        fallback: true,
        files: [path.relative(ws, fallbackFile)],
        output: '在线图像服务不可用（' + (lastError || '无响应') + '），已改为本地降级示意图：\n'
          + path.relative(ws, fallbackFile) + '（' + (fs.statSync(fallbackFile).size / 1024).toFixed(1) + ' KB）\n'
          + '这是文字排版示意图，不是 AI 绘制的艺术图；要生成真实图片请检查网络，或在设置里填 Stable Diffusion WebUI 地址。',
      };
    }
    return {
      ok: true,
      files: saved.map(f => path.relative(ws, f)),
      output: '已生成 ' + saved.length + ' 张（在线免密生成，提示词已发送到 image.pollinations.ai）：\n'
        + saved.map(f => path.relative(ws, f) + '（' + (fs.statSync(f).size / 1024).toFixed(1) + ' KB）').join('\n')
        + (count > n ? '\n免费通道每 45 秒限 1 张，已先生成 1 张；要一次多张请在设置里填 Pollinations Token。' : ''),
    };
  },
};
