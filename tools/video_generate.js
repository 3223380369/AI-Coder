'use strict';

const fs = require('fs');
const path = require('path');
const media = require('../core/media');
const diffusion = require('../core/diffusion');
const imageSize = require('../core/image-size');
const image = require('./image_generate');
const compose = require('./video_compose');
const { inside, run, tail } = require('./_common');

function clamp(n, min, max, fallback) {
  const v = Number(n);
  return Number.isFinite(v) ? Math.max(min, Math.min(max, v)) : fallback;
}

function parseScenes(text) {
  const raw = String(text || '');
  const m = raw.match(/\[[\s\S]*?\]/);
  if (m) {
    try {
      const arr = JSON.parse(m[0]);
      if (Array.isArray(arr)) return arr.map(x => String(x || '').trim()).filter(Boolean).slice(0, 100);
    } catch (_) {}
  }
  return [];
}

async function makeMotionVideo(imageFile, audioFile, outFile, opts) {
  if (!media.ffmpegPath || !fs.existsSync(media.ffmpegPath)) throw new Error('内置 ffmpeg 不可用');
  const w = Math.max(2, (Number(opts.width) || 1280) & ~1);
  const h = Math.max(2, (Number(opts.height) || 720) & ~1);
  const fps = clamp(opts.fps, 1, 60, 30);
  const dur = clamp(opts.duration, 1, 120, 6);
  const total = clamp(opts.totalDuration, 1, 600, dur);
  const args = ['-hide_banner', '-nostdin', '-y', '-loop', '1', '-i', imageFile];
  if (audioFile) args.push('-i', audioFile);
  const zoom = `scale=${w}:${h}:force_original_aspect_ratio=increase,crop=${w}:${h},`
    + `zoompan=z='min(zoom+0.0015,1.25)':x='iw/2-(iw/zoom/2)':y='ih/2-(ih/zoom/2)':d=${Math.round(total * fps)}:s=${w}x${h}:fps=${fps},format=yuv420p`;
  args.push('-vf', zoom, '-r', String(fps), '-c:v', 'libx264', '-preset', 'veryfast', '-pix_fmt', 'yuv420p');
  if (audioFile) args.push('-c:a', 'aac', '-b:a', '128k', '-af', 'apad');
  args.push('-t', String(total));
  args.push(outFile);
  const r = await run(media.ffmpegPath, args, { timeout: 30 * 60, cap: 12000 });
  if (!r.ok || !fs.existsSync(outFile)) throw new Error('合成失败：' + tail(r.stderr || r.error, 5));
  return outFile;
}

module.exports = {
  name: 'video_generate',
  description: '文生视频：优先用本地 stable-diffusion.cpp 的 Wan/LTX 视频扩散直接生成 mp4；未配置视频模型或选择分镜模式时，回退为“文生图 + 本地 TTS + ffmpeg”分镜合成。',
  parameters: {
    type: 'object',
    properties: {
      prompt: { type: 'string', description: '视频主题/脚本；本地视频扩散时就是文生视频提示词' },
      scenes: { type: 'array', items: { type: 'string' }, description: '可选：按顺序的画面提示词，最多 6 个；给 scenes 时走分镜合成' },
      images: { type: 'array', items: { type: 'string' }, description: '可选：已有图片路径，按顺序使用；给了就走分镜合成，不走文生视频' },
      out: { type: 'string', description: '输出 mp4 路径，默认 out/video-ai.mp4' },
      engine: { type: 'string', enum: ['auto', 'local', 'storyboard'], description: 'auto=本地视频扩散可用就直出，否则分镜；local=必须走本地视频扩散；storyboard=强制分镜合成' },
      frames: { type: 'integer', description: '本地视频扩散帧数，自动按 4n+1 对齐；默认按 duration × fps 计算' },
      steps: { type: 'integer', description: '本地视频扩散采样步数，默认取设置' },
      cfg: { type: 'number', description: '本地视频扩散 CFG，0=模型默认' },
      negative: { type: 'string', description: '本地视频扩散反向提示词' },
      count: { type: 'integer', description: '画面数 1-6，默认 3；仅分镜合成使用' },
      duration: { type: 'number', description: '本地视频扩散时为时长秒数；分镜时为每张画面秒数，默认 5' },
      total_duration: { type: 'number', description: '可选：整片目标总秒数；用户说“一分钟/两分钟”时用它精确收口' },
      width: { type: 'integer', description: '成片宽，默认 1280；本地视频扩散默认取视频设置' },
      height: { type: 'integer', description: '成片高，默认 720；本地视频扩散默认取视频设置' },
      image_width: { type: 'integer', description: '生成画面宽，默认取设置里的本地出图宽（512）' },
      image_height: { type: 'integer', description: '生成画面高，默认取设置里的本地出图高（512）' },
      fps: { type: 'integer', description: '帧率，默认 30；本地视频扩散默认取视频设置' },
      narration: { type: 'boolean', description: '分镜模式是否生成中文旁白，默认 true' },
      narration_text: { type: 'string', description: '可选旁白文本；不填用 prompt/scenes 拼接' },
      voice: { type: 'string', description: '可选 Windows 本地音色' },
      seed: { type: 'integer', description: '种子，-1 随机' },
    },
    required: ['prompt'],
  },
  async run(args, ctx) {
    const ws = path.resolve(ctx.workspace || '.');
    const settings = ctx.settings || {};
    const prompt = String(args.prompt || '').trim();
    const hasInputImages = Array.isArray(args.images) && args.images.some(x => String(x || '').trim());
    if (!prompt && !(Array.isArray(args.scenes) && args.scenes.length) && !hasInputImages) return { ok: false, output: 'prompt、scenes 或 images 至少要有一个' };
    const out = inside(ws, args.out || 'out/video-ai.mp4');
    const engine = String(args.engine || settings.videoEngine || 'auto').toLowerCase();
    const vst = diffusion.videoStatus(settings);
    const wantsLocal = engine === 'local' || (engine === 'auto' && vst.available);
    const hasScenes = Array.isArray(args.scenes) && args.scenes.some(x => String(x || '').trim());
    if (wantsLocal && !hasInputImages && !hasScenes) {
      // 本地扩散也要守用户在设置里定下的上限，否则“最大宽高/最大帧率/最大时长”只对分镜成片生效。
      const capW = Math.max(0, Number(settings.videoMaxWidth) || 0);
      const capH = Math.max(0, Number(settings.videoMaxHeight) || 0);
      const capFps = Math.max(0, Number(settings.videoMaxFps) || 0);
      const capDur = Math.max(0, Number(settings.videoMaxDuration) || 0);
      const vw = clamp(args.width, 64, capW > 0 ? capW : 100000, Number(settings.videoLocalWidth) || 832);
      const vh = clamp(args.height, 64, capH > 0 ? capH : 100000, Number(settings.videoLocalHeight) || 480);
      const vfps = clamp(args.fps, 1, capFps > 0 ? capFps : 240, Number(settings.videoLocalFps) || 16);
      const seconds = clamp(args.duration, 0.2, capDur > 0 ? capDur : 600, 2.06);
      const frames = args.frames || Math.round(seconds * vfps) + 1;
      const vr = await diffusion.generateVideo(settings, {
        prompt,
        out,
        width: vw,
        height: vh,
        fps: vfps,
        frames,
        steps: args.steps,
        cfg: args.cfg,
        seed: args.seed,
        negative: args.negative,
      }, ctx);
      if (vr.ok) {
        let meta = '';
        try {
          const p = await media.probe(out);
          meta = '，' + (Number(p.width) || vw) + '×' + (Number(p.height) || vh) + '，' + (Number(p.duration) || seconds).toFixed(2) + ' 秒';
        } catch (_) {}
        return { ok: true, files: [path.relative(ws, out)], output: String(vr.output || '') + meta, meta: vr.meta };
      }
      if (engine === 'local') return vr;
      // auto 模式下本地模型坏了不能把用户卡死，明确写清原因后回退分镜。
      ctx && ctx.log && ctx.log('本地视频扩散失败，回退分镜：' + String(vr.output || '').slice(0, 300));
    }
    const maxW = Math.max(0, Number(settings.videoMaxWidth) || 0);
    const maxH = Math.max(0, Number(settings.videoMaxHeight) || 0);
    const maxFps = Math.max(0, Number(settings.videoMaxFps) || 0);
    const maxDuration = Math.max(0, Number(settings.videoMaxDuration) || 0);
    const maxScenes = Math.max(1, Number(settings.videoMaxScenes) || 1);
    const width = clamp(args.width, 320, maxW > 0 ? maxW : 100000, 1280);
    const height = clamp(args.height, 180, maxH > 0 ? maxH : 100000, 720);
    // 生成画面和成片分辨率分开：扩散模型按硬件自动选原生尺寸，再交给 ffmpeg 推镜放大。
    const diffStatus = diffusion.status(settings);
    const frameSize = imageSize.choose(settings, {
      width: args.image_width,
      height: args.image_height,
      family: diffStatus.family,
      backend: settings.imageLocalBackend,
    });
    const imageWidth = clamp(frameSize.width, 64, maxW > 0 ? maxW : 100000, 512);
    const imageHeight = clamp(frameSize.height, 64, maxH > 0 ? maxH : 100000, 512);
    const fps = clamp(args.fps, 1, maxFps > 0 ? maxFps : 100000, 30);
    const baseDuration = clamp(args.duration, 1, maxDuration > 0 ? maxDuration : Number.MAX_SAFE_INTEGER, 5);
    const count = clamp(args.count, 1, maxScenes, 3);
    const seed = Number(args.seed);
    let scenes = (Array.isArray(args.scenes) ? args.scenes : []).map(s => String(s || '').trim()).filter(Boolean);
    if (!scenes.length) {
      if (count > 1 && typeof ctx.complete === 'function' && ctx.base) {
        try {
          const plan = await ctx.complete(ctx.base, [
            { role: 'system', content: '你是分镜子智能体。只输出一个 JSON 字符串数组，包含 2-' + Math.max(2, count) + ' 个按顺序排列、可直接用于文生图的画面描述；不要解释，不要 Markdown。' },
            { role: 'user', content: '视频主题：' + prompt + '\n请拆成 ' + count + ' 个画面，保持同一主体和视觉风格。' },
          ], Object.assign({}, settings, { maxTokens: 600, deepThinking: false }), ctx.signal);
          scenes = parseScenes(plan);
        } catch (_) {}
      }
      if (!scenes.length) scenes = [prompt];
    }
    scenes = scenes.slice(0, maxScenes);
    // 免费在线图像通道每 45 秒 1 张，没有 Token 时只做一张，避免让用户等几分钟还被限流。
    const hasLocalImage = /^https?:\/\//i.test(String(settings.imageApiUrl || ''));
    const hasFallbackKey = !!String(settings.imageFallbackKey || '').trim();
    const stamp = Date.now();
    const sceneDir = path.join(ws, 'out', 'scenes');
    fs.mkdirSync(sceneDir, { recursive: true });
    const imageRels = [];
    const imageAbs = [];
    const supplied = (Array.isArray(args.images) ? args.images : []).map(x => String(x || '').trim()).filter(Boolean).slice(0, maxScenes);
    if (supplied.length) {
      const svg = supplied.find(p => /\.svg$/i.test(p));
      if (svg) return { ok: false, output: '图片格式不支持：' + svg + '。视频合成只接受 PNG/JPG/WEBP，请先转成 PNG 或 JPG。' };
      for (const p of supplied) {
        const abs = inside(ws, p);
        if (!fs.existsSync(abs)) return { ok: false, output: '图片不存在：' + p };
        imageRels.push(path.relative(ws, abs));
        imageAbs.push(abs);
      }
    } else {
      const n = Math.min(scenes.length, hasLocalImage || hasFallbackKey ? count : 1);
      for (let i = 0; i < n; i++) {
        const rel = path.relative(ws, path.join(sceneDir, 'video-' + stamp + '-' + (i + 1) + '.png'));
        const r = await image.run({
          prompt: scenes[i],
          out: rel,
          width: imageWidth,
          height: imageHeight,
          seed: Number.isFinite(seed) && seed >= 0 ? seed + i : -1,
          count: 1,
        }, ctx);
        if (!r.ok) return { ok: false, output: '第 ' + (i + 1) + ' 张画面生成失败：' + String(r.output || '').slice(0, 500) };
        const files = Array.isArray(r.files) ? r.files : [];
        if (!files.length) return { ok: false, output: '第 ' + (i + 1) + ' 张画面没有返回文件路径：' + String(r.output || '').slice(0, 300) };
        for (const f of files.slice(0, 1)) {
          const abs = inside(ws, f);
          imageRels.push(path.relative(ws, abs));
          imageAbs.push(abs);
        }
      }
    }
    if (!imageAbs.length) return { ok: false, output: '没有可用画面' };

    let audio = '';
    let audioDuration = 0;
    const requestedTotal = Math.max(0, Number(args.total_duration) || 0);
    const totalTarget = requestedTotal > 0
      ? clamp(requestedTotal, 1, maxDuration > 0 ? maxDuration : 600, 5)
      : 0;
    if (args.narration !== false) {
      const narration = String(args.narration_text || '').trim()
        || (scenes.length > 1 ? scenes.map((s, i) => '画面' + (i + 1) + '，' + s).join('。') : prompt);
      if (narration) {
        const wav = path.join(ws, 'out', 'narration-' + stamp + '.wav');
        try {
          await media.tts(narration, wav, { voice: args.voice, rate: 1, settings: ctx.settings });
          audio = wav;
          const p = await media.probe(wav);
          audioDuration = Number(p.duration) || 0;
        } catch (e) {
          return { ok: false, output: '旁白生成失败：' + e.message };
        }
      }
    }
    // 用户给了整片时长时，旁白必须收在目标内：超出 8% 就用 atempo 压回，
    // 不足的部分由 compose/makeMotionVideo 的 apad 补静音，不能反过来把整片拖长。
    if (totalTarget > 0 && audio && audioDuration > totalTarget * 1.08) {
      const speed = Math.max(0.5, Math.min(2, audioDuration / totalTarget));
      const fitted = path.join(ws, 'out', 'narration-fit-' + stamp + '.wav');
      const fr = await run(media.ffmpegPath, ['-hide_banner', '-nostdin', '-y', '-i', audio, '-filter:a', 'atempo=' + speed.toFixed(4), fitted], { timeout: 5 * 60, cap: 8000 });
      if (fr.ok && fs.existsSync(fitted)) {
        try { fs.unlinkSync(audio); } catch (_) {}
        audio = fitted;
        const p2 = await media.probe(fitted);
        audioDuration = Number(p2.duration) || totalTarget;
      }
    }

    fs.mkdirSync(path.dirname(out), { recursive: true });
    const perScene = totalTarget > 0
      ? Math.max(1, Math.round(totalTarget / imageAbs.length))
      : Math.max(baseDuration, audioDuration ? audioDuration / imageAbs.length : 0);
    if (imageAbs.length === 1) {
      try {
        await makeMotionVideo(imageAbs[0], audio, out, { width, height, fps, duration: perScene, totalDuration: totalTarget || perScene });
      } catch (e) {
        return { ok: false, output: e.message };
      }
    } else {
      const relAudio = audio ? path.relative(ws, audio) : '';
      const r = await compose.run({
        images: imageRels,
        audio: relAudio,
        out: args.out || 'out/video-ai.mp4',
        duration: perScene,
        width,
        height,
        fps,
      }, ctx);
      if (!r.ok) return r;
    }
    const mb = (fs.statSync(out).size / 1048576).toFixed(2);
    return {
      ok: true,
      files: [path.relative(ws, out)].concat(imageRels),
      output: '已生成分镜视频：' + path.relative(ws, out) + '（' + mb + ' MB，' + imageAbs.length + ' 个画面'
        + (audio ? '，带本地旁白' : '，无旁白') + (imageAbs.length < scenes.length ? '；免费图像通道限 1 张，其余分镜已省略' : '') + '）',
    };
  },
};
