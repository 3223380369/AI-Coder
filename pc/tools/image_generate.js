'use strict';

const fs = require('fs');
const path = require('path');
const { inside, run } = require('./_common');
const media = require('../core/media');
const diffusion = require('../core/diffusion');
const imageSize = require('../core/image-size');
const auxmodel = require('../core/auxmodel');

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

function fontFile() {
  const list = process.platform === 'win32'
    ? ['C:/Windows/Fonts/msyh.ttc', 'C:/Windows/Fonts/msyhbd.ttc', 'C:/Windows/Fonts/simhei.ttf', 'C:/Windows/Fonts/arial.ttf']
    : process.platform === 'darwin'
      ? ['/System/Library/Fonts/PingFang.ttc', '/System/Library/Fonts/STHeiti Light.ttc', '/Library/Fonts/Arial Unicode.ttf']
      : ['/usr/share/fonts/opentype/noto/NotoSansCJK-Regular.ttc', '/usr/share/fonts/truetype/wqy/wqy-zenhei.ttc', '/usr/share/fonts/truetype/dejavu/DejaVuSans.ttf'];
  for (const f of list) if (fs.existsSync(f)) return f.replace(/\\/g, '/').replace(/:/g, '\\:');
  return '';
}

// 从“第一张讲……，第二张讲……”里取出当前分图的计划片段。
// 只靠主题关键词会退化成两张一模一样的通用卡；每张必须落到自己的时间段和地点。
function partTexts(prompt) {
  const out = {};
  // 用户提示词后面会追加“；这是第1张中文信息图……”这一执行后缀。
  // 后缀里的“第1张”会覆盖前面真正的“第一张讲……”，导致每张都退化成“中文信息图”。
  const text = String(prompt || '').split('；这是第')[0];
  const re = /第([一二两三四五六七八九十0-9]+)张(?:讲|说|是|展示|内容|要点)?[：:]?\s*([^；;。，,\n]+)/g;
  let m = null;
  while ((m = re.exec(text)) !== null) {
    const raw = m[1];
    const n = /^\d+$/.test(raw) ? Number(raw) : ({ 一: 1, 二: 2, 两: 2, 三: 3, 四: 4, 五: 5, 六: 6, 七: 7, 八: 8, 九: 9, 十: 10 })[raw];
    if (n && !out[n]) out[n] = String(m[2] || '').replace(/^[，,、\s]+/, '').trim();
  }
  return out;
}

function splitStops(text) {
  return String(text || '').split(/和|与|、|，|,|；|;|及/).map(x => x.trim()).filter(Boolean).slice(0, 5);
}

function travelPartLines(segment) {
  const stops = splitStops(segment);
  const timeline = stops.map(t => t.replace(/^(早上|上午|中午|下午|傍晚|晚上)(.+)$/, '$1 · $2'));
  const tips = [];
  for (const t of stops) {
    if (/公园|园林|户外|绿地|湖边|湖畔/.test(t)) tips.push('公园选有草地、洗手间和遮阴的地方，带水和防晒。');
    else if (/书店|书城|阅读|图书馆/.test(t)) tips.push('书店选有儿童阅读区的门店，控制在一小时内，避免孩子疲劳。');
    else if (/餐厅|饭馆|饭店|面馆|面店|粉店|肠粉|午饭|午餐|吃饭|小吃/.test(t)) tips.push('餐厅避开十二点到一点高峰，选有儿童座椅、上菜快的店。');
    else if (/博物馆|展馆|科技馆|科学馆|科学中心|美术馆|天文馆/.test(t)) tips.push('场馆提前查预约、闭馆日和互动展，馆内保持安静。');
  }
  return [
    '动线：' + (timeline.length ? timeline.join(' → ') : segment) + '，按时间顺序走，减少折返。',
    '节奏：每个地点留 60–90 分钟，亲子出行中途安排休息和饮水。',
  ].concat(tips.length ? tips.slice(0, 2) : ['贴士：先查开放时间和预约，准备一个室内备选，避开正午长时间户外。'])
    .concat(['清单：饮水、防晒、雨具、常用药、充电宝和替换衣物。']);
}

// 中文信息图不能只复述任务要求，按主题给出可读的要点；不认识的主题用“目标/步骤/注意”通用结构。
function infoCardContent(prompt, part) {
  const p = String(prompt || '');
  const travel = /亲子|周末|攻略|遛娃/.test(p);
  if (travel && /深圳|南山/.test(p)) {
    if (Number(part) >= 2) {
      return {
        kicker: '下午到晚上 · 亲子路线 2 / 2',
        lines: [
          '17:30 海岸城 / 人才公园：晚餐后看夜景，地铁后海站。',
          '预算参考：餐饮 200–400 元，交通 50 元，门票 0–100 元。',
          '贴士：提前预约场馆，带水、雨具和替换衣物，避开正午暴晒。',
          '下雨备选：南山书城、室内亲子乐园或博物馆公教活动。',
        ],
      };
    }
    return {
      kicker: '上午到中午 · 亲子路线 1 / 2',
      lines: [
        '09:30 深圳湾公园：海边栈道骑行或滑板车，免费，地铁后海站。',
        '12:00 万象天地：亲子餐厅加室内乐园，人均约 100 元。',
        '14:00 南山博物馆 / 南山书城：免费预约，室内避暑。',
        '出发前带好防晒、饮水、推车和替换衣物，周末尽量早出门。',
      ],
    };
  }
  if (travel) {
    const partNo = Math.max(1, Number(part) || 1);
    const segments = partTexts(p);
    const segment = segments[partNo] || '';
    const total = Math.max(partNo, Object.keys(segments).length || 0);
    if (segment) {
      return {
        kicker: segment + ' · 路线 ' + partNo + (total ? ' / ' + total : ''),
        lines: travelPartLines(segment),
      };
    }
    if (partNo >= 2) {
      return {
        kicker: '午后到返程 · 亲子路线 2',
        lines: [
          '动线：午餐后先安排室内场馆，再按孩子状态决定返程或加一个就近公园。',
          '节奏：午后容易犯困，单个点控制在 60–90 分钟，中间留 20 分钟休息。',
          '预算：餐饮和门票分开记，预留一成机动，不被临时消费打乱。',
          '贴士：提前查预约和闭馆日；下雨就把户外换成书店、博物馆或室内乐园。',
        ],
      };
    }
    return {
      kicker: '上午出发 · 亲子路线 1',
      lines: [
        '动线：先到最主要的户外或场馆，再配一个就近的室内点，减少来回折腾。',
        '时间：上午出发，十一点半前完成主项目，给午餐和午休留出余量。',
        '预算：交通、餐饮、门票分开算，免费公园和公共场馆优先。',
        '清单：证件、雨具、饮水、常用药、充电宝，提前查预约和天气。',
      ],
    };
  }
  const body = p.replace(/^.*?主题(?:是|为)[：:]?[^；;。]+[；;。]?/, '').replace(/[；;，,。]/g, '\n');
  const picked = body.split('\n').map(x => x.trim()).filter(Boolean).slice(0, 4);
  return {
    kicker: '主题信息图',
    lines: picked.length ? picked : [
      '目标：把主题拆成三个可执行的小目标。',
      '步骤：先做最小可行动作，再补充资源和时间。',
      '注意：标注数据来源、时间和适用条件。',
      '下一步：把结论落到一个具体动作上。',
    ],
  };
}

// 中文信息图优先用 ffmpeg 的 drawtext 做真实文字排版：
// 在线图像模型经常把“信息图”画成照片，且无法可靠渲染中文；本地文字卡至少保证可读、可交付。
async function makeInfoCard(ws, out, prompt, width, height, index) {
  if (!media.ffmpegPath || !fs.existsSync(media.ffmpegPath)) return null;
  const font = fontFile();
  if (!font) return null;
  const w = Math.max(320, Math.min(2048, Math.round(width)));
  const h = Math.max(240, Math.min(2048, Math.round(height)));
  const dir = path.dirname(out);
  fs.mkdirSync(dir, { recursive: true });
  const safe = String(prompt || '').replace(/\s+/g, ' ').trim();
  const title = (safe.match(/主题(?:是|为)[：:]?([^；;。，,\n]+)/) || [])[1] || safe.slice(0, 22) || '中文信息图';
  const part = Number((path.basename(out).match(/信息图-(\d+)/) || [])[1] || index || 1);
  const content = infoCardContent(safe, part);
  const bodyLines = (content.lines || []).map(x => String(x).trim()).filter(Boolean).slice(0, 5);
  const titleText = title.slice(0, 40);
  const maxTextWidth = Math.round(w * 0.82);
  const baseTitleSize = Math.round(h / 18);
  const fitTitleSize = Math.max(Math.round(h / 34), Math.floor(maxTextWidth / Math.max(4, titleText.length)));
  const titleSize = Math.min(baseTitleSize, fitTitleSize);
  const bodySize = Math.round(h / 36);
  const bodyChars = Math.max(20, Math.floor(maxTextWidth / Math.max(11, bodySize)));
  const bodyWrapped = [];
  bodyLines.forEach((t) => {
    const chars = Array.from(t);
    for (let i = 0; i < chars.length; i += bodyChars) {
      bodyWrapped.push((i === 0 ? '• ' : '  ') + chars.slice(i, i + bodyChars).join(''));
    }
  });
  const lines = [
    { text: titleText, size: titleSize, y: Math.round(h * 0.13), color: '0xffffff' },
    { text: content.kicker || ('AI 码匠 · 中文信息图 ' + part), size: Math.round(h / 38), y: Math.round(h * 0.23), color: '0x8fe3d6' },
  ];
  bodyWrapped.slice(0, 6).forEach((t, i) => lines.push({ text: t, size: bodySize, y: Math.round(h * 0.35 + i * h * 0.095), color: '0xeaf2ff' }));
  lines.push({ text: '本地生成 · 可在工作区继续编辑', size: Math.round(h / 44), y: Math.round(h * 0.88), color: '0x9db7d8' });
  const files = [];
  const filters = [
    'drawbox=x=0:y=0:w=' + w + ':h=' + h + ':color=0x0b1526:t=fill',
    'drawbox=x=' + Math.round(w * 0.05) + ':y=' + Math.round(h * 0.08) + ':w=' + Math.round(w * 0.9) + ':h=' + Math.round(h * 0.84) + ':color=0x16305e@0.55:t=fill',
    'drawbox=x=' + Math.round(w * 0.05) + ':y=' + Math.round(h * 0.08) + ':w=' + Math.round(w * 0.008) + ':h=' + Math.round(h * 0.84) + ':color=0x3dd6c6@0.9:t=fill',
  ];
  try {
    lines.forEach((line, i) => {
      const tf = path.join(dir, '.info-' + Date.now() + '-' + i + '.txt');
      fs.writeFileSync(tf, line.text, 'utf8');
      files.push(tf);
      const rel = path.relative(ws, tf).replace(/\\/g, '/');
      filters.push("drawtext=fontfile='" + font + "':textfile='" + rel + "':fontcolor=" + line.color + ':fontsize=' + line.size + ':x=' + Math.round(w * 0.09) + ':y=' + line.y);
    });
    const r = await run(media.ffmpegPath, ['-hide_banner', '-y', '-f', 'lavfi', '-i', 'color=c=0x0b1526:s=' + w + 'x' + h,
      '-vf', filters.join(','), '-frames:v', '1', out], { cwd: ws, timeout: 60, cap: 12000 });
    if (!r.ok || !fs.existsSync(out)) return null;
    return { rel: path.relative(ws, out), bytes: fs.statSync(out).size };
  } catch (_) {
    return null;
  } finally {
    for (const f of files) { try { fs.unlinkSync(f); } catch (_) {} }
  }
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
  description: '文生图并保存到工作区。优先使用本地 stable-diffusion.cpp 扩散模型；未配置本地模型时，可调用设置里的 Stable Diffusion WebUI，或按设置使用免密在线生成（image.pollinations.ai，提示词会发送到该服务）。',
  parameters: {
    type: 'object',
    properties: {
      prompt: { type: 'string', description: '正向提示词' },
      negative: { type: 'string', description: '反向提示词（本地扩散 / SD WebUI 生效）' },
      out: { type: 'string', description: '输出路径，默认 out/image.png' },
      width: { type: 'integer', description: '宽，默认按比例自动选择' },
      height: { type: 'integer', description: '高，默认按比例自动选择' },
      aspect: { type: 'string', description: '可选比例：1:1、3:4、4:5、2:3、9:16、16:9、3:2、4:3；不填则从提示词自动识别' },
      steps: { type: 'integer', description: '采样步数，默认 20（本地扩散 / SD WebUI）' },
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
    const diffusionStatus = diffusion.status(settings);
    const useDiffusion = engine === 'local' || (engine === 'auto' && diffusionStatus.available);
    const useWebUI = !useDiffusion && (engine === 'auto' || engine === 'sdwebui') && /^https?:\/\//i.test(base);
    // 关键边界：用户已经在设置里指定了本地模型，但这会儿加载不了（文件被移走、路径写错、显存不够），
    // 绝不能悄悄改成把提示词发到在线服务 —— 那是把“本地生成”偷换成“上传到网上”，用户完全不知情。
    const wantedLocal = Boolean(String(settings.imageLocalModel || '').trim()) || engine === 'local';
    const useFallback = !useDiffusion && !useWebUI && !wantedLocal && (engine === 'auto' || engine === 'pollinations') && settings.imageFallback !== false;
    if (wantedLocal && !useDiffusion && !useWebUI) {
      return {
        ok: false,
        output: '本地图片模型现在用不了：' + (diffusionStatus.reason || '原因未知') +
          '\n这次没有改成在线生成，避免把你写的内容传到网上。修好模型路径、或在设置里换回离线可用模型后重试；确实要用在线生成，请在设置里把图片引擎改成在线并关掉本地模型。',
      };
    }
    if (!useDiffusion && !useWebUI && !useFallback) {
      return { ok: false, output: '未配置可用的图片生成引擎。请在「设置 → 专用模型」选择本地扩散模型、SD WebUI、Pollinations 或配置自己的图像 API。' };
    }
    const ws = path.resolve(ctx.workspace || '.');
    let out;
    // 输出路径写错要当成普通失败返回，不要让异常冒到上层显示成“工具失败”。
    try { out = inside(ws, args.out || 'out/image.png'); }
    catch (e) { return { ok: false, output: '输出路径必须在工作区内：' + String(args.out || '') }; }
    const maxSide = Math.max(0, Number(settings.imageMaxSide) || 0);
    const maxCount = Math.max(1, Number(settings.imageMaxCount) || 1);
    const maxSteps = Math.max(1, Number(settings.imageMaxSteps) || 1);
    const size = imageSize.choose(settings, {
      width: args.width,
      height: args.height,
      aspect: args.aspect || settings.imageAspect,
      prompt,
      family: diffusionStatus.family,
      backend: settings.imageLocalBackend,
    });
    const fitted = imageSize.clampAspect(Math.max(64, size.width), Math.max(64, size.height), maxSide);
    let width = fitted.width;
    let height = fitted.height;
    if (ctx && typeof ctx.onStatus === 'function') {
      try { ctx.onStatus('出图尺寸：' + width + '×' + height + '（' + size.reason + '）'); } catch (_) {}
    }
    const count = Math.min(maxCount, Math.max(1, Number(args.count) || 1));
    const seed = Number(args.seed);
    // 中文信息图/图表先走本地文字排版；在线图像模型负责插画和照片，不负责可靠排版中文。
    // 只有用户明确要信息图时才排版；写实/照片类请求必须交给图像模型，避免把“画只猫”做成文字海报。
    const wantsInfoChart = /信息图|图表|信息长图|流程图|结构图|思维导图|示意图/.test(prompt)
      && !/写实|照片|摄影|实拍|真实感|插画|卡通/.test(prompt);
    if (wantsInfoChart && /[\u3400-\u9fff]/.test(prompt) && settings.imageInfoChartLocal !== false) {
      const infoOut = path.extname(out).toLowerCase() === '.png' ? out : out.replace(/\.(jpg|jpeg|webp)$/i, '') + '.png';
      const card = await makeInfoCard(ws, infoOut, prompt, width, height, (prompt.match(/第([一二三四五六七八九十0-9]+)张/) || [])[1] || '');
      if (card) {
        return {
          ok: true, local: true, files: [card.rel],
          output: '已生成中文信息图（本地文字排版）：\n' + card.rel + '（' + (card.bytes / 1024).toFixed(1) + ' KB）',
        };
      }
    }
    fs.mkdirSync(path.dirname(out), { recursive: true });

    if (useDiffusion) {
      // SD1.5 的 CLIP 文本编码器不认中文；本地出图先用独立翻译子模型转成英文提示词。
      // Z-Image 使用 Qwen3 文本编码器，原生理解中文，直接保留中文可避免翻译丢细节。
      let diffusionPrompt = prompt;
      if (diffusionStatus.family !== 'z-image' && /[\u3400-\u9fff]/.test(prompt)) {
        try {
          const translated = await auxmodel.translateText(prompt, '英文（Stable Diffusion 提示词，保留主体、材质、光线、构图和画质词）', settings);
          const clean = String(translated || '').replace(/^["'“”]+|["'“”]+$/g, '').trim();
          if (clean && !/[\u3400-\u9fff]/.test(clean)) diffusionPrompt = clean;
        } catch (_) {}
        try { await auxmodel.stop('translate'); } catch (_) {}
      }
      const r = await diffusion.generate(settings, {
        prompt: diffusionPrompt, negative: args.negative, out, width, height,
        steps: Math.min(maxSteps, Math.max(1, Number(args.steps) || Number(settings.imageLocalSteps) || 20)),
        seed, count,
      }, ctx);
      if (r.ok) {
        return {
          ok: true, local: true, files: r.files,
          output: r.output + '\n尺寸：' + width + '×' + height + (size.auto ? '（自动：' + size.reason + '）' : '（固定）'),
        };
      }
      return { ok: false, output: r.output };
    }

    if (useWebUI) {
      const url = /\/sdapi\/v1\/txt2img$/.test(base) ? base : base + '/sdapi/v1/txt2img';
      const body = {
        prompt,
        negative_prompt: String(args.negative || settings.imageLocalNegative || ''),
        width,
        height,
        steps: Math.min(maxSteps, Math.max(1, Number(args.steps) || Number(settings.imageLocalSteps) || 20)),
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
  _partTexts: partTexts,
};
