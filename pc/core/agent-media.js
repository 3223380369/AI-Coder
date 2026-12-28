'use strict';

// 媒体任务的确定性辅助：意图识别、数量/时长解析、旁白、文件名和真实产物补全。
// execTool 由 agent 注入，避免与工具循环互相 require。

// 媒体提示词长度由设置决定：0 表示不做任何截断，把用户原话完整交给生成后端。
// 放在工厂函数外面，测试可以直接调用它验证“0=不截断”。
function promptText(settings, text) {
  const cap = Number(settings && settings.mediaPromptChars);
  const s = String(text || '').trim();
  return Number.isFinite(cap) && cap > 0 ? s.slice(0, Math.floor(cap)) : s;
}

function createMediaFlow({ execTool, media, intent, fs, path }) {
const CN_NUM = { 一: 1, 二: 2, 两: 2, 三: 3, 四: 4, 五: 5, 六: 6, 七: 7, 八: 8, 九: 9, 十: 10 };
function cnNumber(raw) {
  if (/^\d+$/.test(String(raw))) return Number(raw);
  const s = String(raw || '').trim();
  if (CN_NUM[s]) return CN_NUM[s];
  const m = s.match(/^十([一二三四五六七八九])$/);
  if (m) return 10 + (CN_NUM[m[1]] || 0);
  const m2 = s.match(/^([一二三四五六七八九])十([一二三四五六七八九]?)$/);
  if (m2) return (CN_NUM[m2[1]] || 0) * 10 + (CN_NUM[m2[2]] || 0);
  return 0;
}
// 时长必须跟用户原话走：一分钟、两分钟、90 秒、一分半都识别，
// 以前只识别“两/二分钟”，用户要一分钟时会被拖成旁白全长。
function mediaDuration(text, settings) {
  const s = String(text || '');
  let sec = 0;
  let m = s.match(/([一二两三四五六七八九十0-9]+)\s*分钟/);
  if (m) sec = cnNumber(m[1]) * 60;
  if (!sec && (m = s.match(/([一二两三四五六七八九十0-9]+)\s*分\s*半/))) sec = cnNumber(m[1]) * 60 + 30;
  if (!sec && (m = s.match(/([0-9]+)\s*分钟/))) sec = Number(m[1]) * 60;
  if (!sec && (m = s.match(/([0-9]+)\s*秒/))) sec = Number(m[1]);
  if (!sec && (m = s.match(/([一二两三四五六七八九十0-9]+)\s*秒/))) sec = cnNumber(m[1]);
  const cap = Math.max(0, Number(settings && settings.videoMaxDuration) || 0);
  if (sec > 0 && cap > 0) sec = Math.min(sec, cap);
  return sec;
}
function mediaCount(text, settings) {
  const cap = Math.max(1, Number(settings && settings.imageMaxCount) || 4);
  const m = String(text || '').match(/([一二两三四五六七八九十0-9]+)\s*(?:张|幅|个)/);
  if (!m) return 1;
  const raw = m[1];
  if (/^\d+$/.test(raw)) return Math.max(1, Math.min(cap, Number(raw) || 1));
  return Math.max(1, Math.min(cap, CN_NUM[raw] || 1));
}
function hasMediaIntent(text, settings) {
  const s = String(text || '');
  // 复用统一意图正则，避免“画一张图”“画只猫”这类纯中文说法漏判。
  const image = intent.RE_VISUAL.test(s)
    && !/编辑|修改|裁剪|压缩|识别|读取|转写/.test(s);
  const video = /(?:生成|制作|合成|做|出|剪).{0,16}(?:视频|短片|片子)/.test(s)
    && !/剪辑已有|转写|识别|读取|解析/.test(s);
  // 音乐生成同样走确定性补全：4B 很容易只写“已生成音乐”并编一个文件名，
  // 实际没有调用 music_generate。这里只认明确的“生成/制作/创作”意图，避免把播放、识别当生成。
  const music = /音乐|歌曲|作曲|编曲|配乐|旋律|纯音乐|soundtrack/i.test(s)
    && /(?:生成|制作|创作|写|编曲|作曲|来一段|来一首|配乐|输出)/.test(s)
    && !/播放|停止|暂停|音量|识别|转写|分析|剪辑已有/.test(s);
  return { image, video, music, count: mediaCount(s, settings), duration: mediaDuration(s, settings) };
}
// 旁白必须跟着本轮主题走。旧版只要出现“亲子/周末”就套用深圳南山固定稿，
// 换城市后会读出完全无关的地点，这是不能接受的硬编码。
function mediaParts(text) {
  const out = {};
  const re = /第([一二两三四五六七八九十0-9]+)张(?:讲|说|是|展示|内容|要点)?[：:]?\s*([^；;。，,\n]+)/g;
  let m = null;
  while ((m = re.exec(String(text || ''))) !== null) {
    const n = cnNumber(m[1]);
    if (n) out[n] = String(m[2] || '').replace(/^[，,、\s]+/, '').trim();
  }
  return out;
}
function mediaTheme(text) {
  const s = String(text || '');
  const m = s.match(/主题(?:是|为)[：:]?([^；;。，,\n]+)/);
  if (m && m[1].trim()) return m[1].trim();
  return s.replace(/^.*?(?:请|帮我)?(?:实际)?(?:完成|生成|制作|做)[^，。；]{0,20}/, '').replace(/[；;。].*$/, '').trim().slice(0, 28) || '本轮主题';
}
function narrateSegment(segment) {
  const stops = String(segment || '').split(/和|与|、|，|,|；|;|及/).map(x => x.trim()).filter(Boolean);
  let time = '';
  const out = [];
  for (const t of stops) {
    const m = t.match(/^(早上|上午|中午|下午|傍晚|晚上)(.+)$/);
    if (m) {
      time = m[1];
      out.push(time + '安排' + m[2]);
    } else {
      out.push((out.length ? '然后去' : '安排') + t);
    }
  }
  return out.join('，');
}
function mediaNarration(userText, fallback, seconds) {
  const s = String(userText || '');
  if (!s) return String(fallback || '').trim();
  const title = mediaTheme(s);
  const parts = mediaParts(s);
  const plan = Object.keys(parts).sort((a, b) => a - b).map(k => parts[k]).filter(Boolean);
  const body = plan.length
    ? plan.map(narrateSegment).join('；')
    : '按上午、午餐、下午三段安排，先把主目的地走完，再补一个就近的室内点';
  const base = title + '。' + body + '。上午出门尽量避开早高峰，午后安排室内，傍晚根据孩子状态返程。'
    + '亲子出行不要把行程排满，每个地点留出六十分钟到九十分钟，中途补水和休息。'
    + '中午吃饭避开十二点半高峰，博物馆先看互动展，孩子累了就提前返程。'
    + '公园优先选有草地、洗手间和遮阴的地方，书店选有儿童阅读区的门店，餐厅选有儿童座椅、上菜快的店，博物馆选有互动展的馆。'
    + '出发前查天气、预约和交通，带上雨具、常用药、充电宝和替换衣物；如果下雨，把户外换成室内乐园、书店或博物馆，减少来回折腾。';
  const target = Math.max(0, Number(seconds) || 0);
  if (target >= 90) {
    return base + '公园和博物馆先查开放时间，餐厅提前取号，随身带一套孩子的替换衣物。'
      + '如果孩子年龄小，就把半天压缩成两个点，主目的地玩透，另一个点作为下雨或体力不足时的备选。'
      + '路线尽量选地铁或步行能到的地方，婴儿车要确认电梯和无障碍通道。'
      + '中途安排一次加餐和洗手间，孩子出现疲劳就先休息，不为了打卡赶下一个点。';
  }
  return base;
}

function mediaFiles(result, extRe) {
  if (!result || !Array.isArray(result.files)) return [];
  return result.files.map(String).filter(f => extRe.test(f));
}
// 纯媒体任务不需要 4B 模型先规划：它很容易跳过生图直接编造图片名。
// 只要没有调研/报告/代码等前置步骤，就首页直接执行确定性媒体流水线。
function isMediaOnlyPrompt(text, settings) {
  const s = String(text || '');
  const intent = hasMediaIntent(s, settings);
  if (!intent.image && !intent.video && !intent.music) return false;
  return !/(调研|检索|搜索|查资料|最新|报告|分析|对比|总结|代码|项目|修复|安装|配置|教程)/.test(s);
}
// 4B 模型经常把“生成信息图/视频”理解成写设计说明或字符画。这里在模型收尾后做一次
// 确定性补齐：只要用户明确要媒体、且本轮没有真正调用对应工具，就实际执行工具并附上产物。
function mediaFileName(ws, rel) {
  return path.isAbsolute(String(rel)) ? String(rel) : path.join(ws, String(rel));
}
// 用户明确写“保存到 out/xxx.png”时，确定性补全也要尊重这个路径；
// 没有写才用稳定的默认名。只接受带已知媒体扩展名的相对路径，避免把整句话当文件名。
function requestedMediaPath(text, extRe, fallback) {
  const m = String(text || '').match(/(?:保存到|保存为|输出到|输出为|放到|写入)\s*([^\s，。；、]+\.(?:png|jpe?g|webp|wav|mp3|m4a|flac|ogg))/i);
  if (!m) return fallback;
  const p = String(m[1]).replace(/^["'“”]+|["'“”]+$/g, '').trim();
  return extRe.test(p) ? p : fallback;
}

function imageDimensions(file) {  try {
    const b = fs.readFileSync(file);
    if (b.length >= 24 && b.toString('ascii', 1, 4) === 'PNG') {
      return { width: b.readUInt32BE(16), height: b.readUInt32BE(20) };
    }
  } catch (_) {}
  return null;
}

function formatDuration(sec) {
  const n = Math.max(0, Number(sec) || 0);
  const m = Math.floor(n / 60);
  const s = (n - m * 60).toFixed(2).padStart(5, '0');
  return String(m).padStart(2, '0') + ':' + s;
}

async function autoCompleteMedia(options) {  const { userText, answer, usedNames, workspace, fetchText, settings, base, complete, signal, onTool, beforeHeavyTool, afterHeavyTool } = options;
  const intent = hasMediaIntent(userText, settings);
  if (!intent.image && !intent.video && !intent.music) return null;
  const ws = workspace;
  const additions = [];
  const images = [];
  // 只有用户真的点名“信息图/图表/流程图”时才排版成文字卡；普通“画一张图/画只猫”
  // 必须是图像模型直出画面，不能被追加的执行后缀带成中文信息图。
  const infoChart = /信息图|图表|信息长图|流程图|结构图|思维导图|示意图/.test(String(userText || ''))
    && !/写实|照片|摄影|实拍|真实感/.test(String(userText || ''));
  // 只认“真实产出文件”，不认工具名。模型可能调用了 video_generate 但参数里的图片不存在，
  // 这种失败调用不能算完成，否则收尾时就不会补生成，用户最后什么文件都没有。
  const existing = mediaFiles(options.imageResult, /\.(png|jpe?g|webp|mp4)$/i);
  const imageDone = existing.some(f => /\.(png|jpe?g|webp)$/i.test(f));
  const videoDone = existing.some(f => /\.mp4$/i.test(f));
  const ctx = { workspace: ws, fetchText, settings, base, complete, signal, userText, researchDone: true };
  let count = 0;
  const runOne = async (tool, args) => {
    if (onTool) onTool({ name: tool, args: Object.assign({ tool }, args) });
    const heavy = ['image_generate', 'video_generate', 'music_generate'].includes(String(tool || ''));
    let r;
    if (heavy && typeof beforeHeavyTool === 'function') {
      try { await beforeHeavyTool(tool); } catch (_) {}
    }
    try {
      r = await execTool(Object.assign({ tool }, args), ctx);
    } finally {
      if (heavy && typeof afterHeavyTool === 'function') {
        try { await afterHeavyTool(tool); } catch (_) {}
      }
    }
    if (onTool) onTool({ name: tool, args: Object.assign({ tool }, args), result: r });
    usedNames.add(tool);
    count++;
    return r;
  };
  if (intent.image && !imageDone) {
    const want = intent.count;
    for (let i = 0; i < want; i++) {
      const args = infoChart
        ? {
          prompt: promptText(settings, userText) + '；这是第' + (i + 1) + '张中文信息图，标题清晰，要点分区',
          out: requestedMediaPath(userText, /\.(png|jpe?g|webp)$/i, 'out/信息图-' + (i + 1) + '.png'),
          width: 1024, height: 768, count: 1,
        }
        : {
          prompt: promptText(settings, userText),
          out: requestedMediaPath(userText, /\.(png|jpe?g|webp)$/i, 'out/图片-' + (i + 1) + '.png'),
          count: 1,
        };
      const r = await runOne('image_generate', args);
      const got = mediaFiles(r, /\.(png|jpe?g|webp)$/i);
      images.push(...got);
      if (r && r.ok) {
        const f = got[0] || '';
        const dim = f ? imageDimensions(mediaFileName(ws, f)) : null;
        additions.push('图片' + (i + 1) + '：' + (f || String(r.output || '').split('\n')[1] || '已生成') + (dim ? '（' + dim.width + '×' + dim.height + '）' : ''));
      } else additions.push('图片' + (i + 1) + '生成失败：' + String((r && r.output) || '无输出').slice(0, 180));
      // 只有在线免费通道需要等 45 秒窗口；本地信息图/本地引擎可以立即生成下一张。
      if (i + 1 < want && !(r && r.local)) await new Promise(res => setTimeout(res, 50000));
    }
  } else if (intent.image && imageDone) {
    images.push(...existing.filter(f => /\.(png|jpe?g|webp)$/i.test(f)));
    // 已有真实图片，不重复生图。
  }
  // 音乐是独立媒体类型，不能只靠 4B 写一句“已生成”。这里直接调用真实工具，
  // 并从返回的 files 和 ffprobe 读时长，避免把不存在的路径写进回答。
  const audioDone = mediaFiles(options.imageResult, /\.(wav|mp3|m4a|flac|ogg|opus)$/i);
  if (intent.music && !audioDone.length) {
    const seconds = Number(intent.duration) > 0 ? Number(intent.duration) : Number(settings.musicLocalDurationSec) || 8;
    const r = await runOne('music_generate', {
      prompt: promptText(settings, userText),
      path: requestedMediaPath(userText, /\.(wav|mp3|m4a|flac|ogg)$/i, 'out/音乐-1.wav'),
      format: 'wav',
      duration: seconds,
    });
    const got = mediaFiles(r, /\.(wav|mp3|m4a|flac|ogg|opus)$/i);
    if (r && r.ok) {
      const f = got[0] || 'out/音乐-1.wav';
      let fact = '';
      try {
        const p = await media.probe(mediaFileName(ws, f));
        if (p && p.duration) fact = '（' + formatDuration(p.duration) + (p.audioCodec ? '，' + p.audioCodec : '') + '）';
        const size = fs.statSync(mediaFileName(ws, f)).size;
        if (size) fact = fact.replace(/）$/, '，' + (size / 1024 / 1024).toFixed(1) + ' MB）');
      } catch (_) {}
      additions.push('音乐1：' + f + fact);
    } else {
      additions.push('音乐生成失败：' + String((r && r.output) || '无输出').slice(0, 220));
    }
  } else if (intent.music && audioDone.length) {
    additions.push('音乐1：' + audioDone[0]);
  }
  if (intent.video && !videoDone) {
    const imgs = images.length ? images : existing.filter(f => /\.(png|jpe?g|webp)$/i.test(f));
    const wantTotal = Math.max(0, Number(intent.duration) || 0);
    // 视频的宽高、帧率、帧数一律取用户设置，不再在代码里写死 1280×720 / 24fps / 121 帧。
    // 本地扩散模式下这几项尤其关键：设置成 256×256、9 帧，CPU 也只要几分钟；
    // 一旦被写死成 720p 121 帧，同一台机器要跑几个小时，等于把用户的配置废掉。
    const vSet = settings || {};
    const vWidth = Math.max(64, Math.round(Number(vSet.videoLocalWidth) || 1280));
    const vHeight = Math.max(64, Math.round(Number(vSet.videoLocalHeight) || 720));
    const vFps = Math.max(1, Math.round(Number(vSet.videoLocalFps) || 24));
    const vFrames = Math.max(0, Math.round(Number(vSet.videoLocalFrames) || 0));
    const perByFrames = vFrames ? Math.max(1, Math.round(vFrames / vFps)) : 0;
    const per = perByFrames || (imgs.length && wantTotal ? Math.max(1, Math.round(wantTotal / imgs.length)) : 5);
    const narrationText = mediaNarration(String(userText || ''), String(answer || '').replace(/[#*`>|-]/g, ' ').replace(/\s+/g, ' ').trim(), wantTotal);
    const r = await runOne('video_generate', {
      prompt: promptText(settings, userText),
      images: imgs,
      out: 'out/长任务短片.mp4',
      duration: per,
      total_duration: wantTotal || undefined,
      width: vWidth, height: vHeight, fps: vFps,
      narration: true,
      narration_text: narrationText,
    });
    const got = mediaFiles(r, /\.mp4$/i);
    if (r && r.ok) {
      const f = got[0] || 'out/长任务短片.mp4';
      let fact = '';
      try {
        const p = await media.probe(mediaFileName(ws, f));
        if (p && p.duration) fact += '（' + formatDuration(p.duration) + (p.width ? '，' + p.width + '×' + p.height : '') + '，' + (p.videoCodec || '视频') + (p.audioCodec ? ' + ' + p.audioCodec : '') + '）';
      } catch (_) {}
      // 旁白文件在同一 out 目录，按修改时间取最新，给用户真实的旁白时长和音频参数。
      try {
        const outDir = path.dirname(mediaFileName(ws, f));
        const narr = fs.readdirSync(outDir).filter(n => /^narration-.*\.wav$/i.test(n))
          .map(n => ({ n, t: fs.statSync(path.join(outDir, n)).mtimeMs }))
          .sort((a, b) => b.t - a.t)[0];
        if (narr) {
          const p = await media.probe(path.join(outDir, narr.n));
          if (p && p.duration) fact += '；旁白 ' + formatDuration(p.duration) + '，' + (p.audioCodec || '音频');
        }
      } catch (_) {}
      additions.push('视频：' + f + fact);
    } else additions.push('视频生成失败：' + String((r && r.output) || '无输出').slice(0, 220));
  }
  if (!additions.length) return null;
  return { additions, count };
}

  return {
    cnNumber, mediaDuration, mediaCount, hasMediaIntent, mediaParts, mediaTheme,
    narrateSegment, mediaNarration, mediaFiles, isMediaOnlyPrompt,
    mediaFileName, requestedMediaPath, imageDimensions, formatDuration, autoCompleteMedia,
  };
}

module.exports = { createMediaFlow, promptText };
