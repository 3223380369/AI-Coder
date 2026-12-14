const fs = require('fs');
const os = require('os');
const path = require('path');
const { execFile } = require('child_process');

let ffmpegPath = '';
try { ffmpegPath = require('@ffmpeg-installer/ffmpeg').path; } catch (_) { ffmpegPath = ''; }
// 打包后 node_modules 不一定跟着进 resources/app；优先找随包 runtime/ffmpeg。
if (!ffmpegPath || !fs.existsSync(ffmpegPath)) {
  const candidates = [
    path.join(__dirname, '..', 'runtime', 'ffmpeg', 'ffmpeg.exe'),
    path.join(__dirname, '..', 'node_modules', '@ffmpeg-installer', 'win32-x64', 'ffmpeg.exe'),
    path.join(__dirname, '..', 'node_modules', '@ffmpeg-installer', 'ffmpeg', 'ffmpeg.exe'),
  ];
  for (const p of candidates) {
    if (fs.existsSync(p)) { ffmpegPath = p; break; }
  }
}

const ASR_BASES = [
  path.join(__dirname, '..', 'runtime', 'asr', 'sherpa-onnx-paraformer-zh-small-2024-03-09'),
  path.join(process.resourcesPath || '', 'runtime', 'asr', 'sherpa-onnx-paraformer-zh-small-2024-03-09'),
];
const ASR_DIR = ASR_BASES.find(p => fs.existsSync(path.join(p, 'model.int8.onnx'))) || ASR_BASES[0];
const ASR_MODEL = path.join(ASR_DIR, 'model.int8.onnx');
const ASR_TOKENS = path.join(ASR_DIR, 'tokens.txt');

let sherpa = null;
let recognizer = null;
let loading = null;
let lastError = '';

function ensureSherpa() {
  if (!sherpa) sherpa = require('sherpa-onnx-node');
  return sherpa;
}

async function getRecognizer() {
  if (recognizer) return recognizer;
  if (loading) return loading;
  loading = (async () => {
    const s = ensureSherpa();
    if (!fs.existsSync(ASR_MODEL)) throw new Error('缺少离线语音模型：' + ASR_MODEL);
    if (!fs.existsSync(ASR_TOKENS)) throw new Error('缺少语音模型词表：' + ASR_TOKENS);
    const cfg = {
      featConfig: { sampleRate: 16000, featureDim: 80 },
      modelConfig: {
        paraformer: { model: ASR_MODEL },
        tokens: ASR_TOKENS,
        numThreads: Math.max(1, os.cpus().length),
        provider: 'cpu',
        debug: 0
      }
    };
    recognizer = await s.OfflineRecognizer.createAsync(cfg);
    return recognizer;
  })();
  try { return await loading; } finally { loading = null; }
}

function run(cmd, args, timeoutMs) {
  return new Promise((resolve) => {
    execFile(cmd, args, { windowsHide: true, timeout: timeoutMs || 30 * 60 * 1000, maxBuffer: 8 * 1024 * 1024 }, (err, stdout, stderr) => {
      resolve({ ok: !err, code: err ? (err.code || -1) : 0, stdout: String(stdout || ''), stderr: String(stderr || ''), error: err ? err.message : '' });
    });
  });
}

function isMedia(p) {
  const e = path.extname(String(p || '')).toLowerCase();
  return ['.mp3', '.wav', '.m4a', '.aac', '.flac', '.ogg', '.opus', '.wma', '.amr', '.mp4', '.mkv', '.mov', '.avi', '.webm', '.flv', '.m4v', '.ts'].includes(e);
}

function isVideo(p) {
  return ['.mp4', '.mkv', '.mov', '.avi', '.webm', '.flv', '.m4v', '.ts'].includes(path.extname(String(p || '')).toLowerCase());
}

function safeTemp(name) {
  const dir = path.join(os.tmpdir(), 'ai-coder-media');
  fs.mkdirSync(dir, { recursive: true });
  return path.join(dir, String(name || 'media') + '-' + Date.now() + '-' + Math.random().toString(16).slice(2));
}

async function decodeToWav(filePath, onProgress) {
  if (!ffmpegPath || !fs.existsSync(ffmpegPath)) throw new Error('内置 ffmpeg 不可用');
  if (!fs.existsSync(filePath)) throw new Error('文件不存在：' + filePath);
  const out = safeTemp('decode') + '.wav';
  if (onProgress) onProgress('正在提取音轨并转成 16k 单声道…');
  const r = await run(ffmpegPath, ['-hide_banner', '-nostdin', '-y', '-i', filePath, '-vn', '-ac', '1', '-ar', '16000', '-acodec', 'pcm_s16le', out]);
  if (!r.ok || !fs.existsSync(out)) {
    let msg = (r.stderr || r.error || '解码失败').split(/\r?\n/).filter(Boolean).slice(-4).join(' | ');
    if (/does not contain any stream|Output file .* does not contain/i.test(msg)) msg = '这个文件里没有可用的音频轨（可能只有画面）';
    throw new Error(msg || '解码失败');
  }
  return out;
}

async function transcribe(filePath, opts) {
  opts = opts || {};
  const t0 = Date.now();
  if (!isMedia(filePath)) throw new Error('不支持的音视频格式：' + path.extname(filePath || ''));
  const wav = await decodeToWav(filePath, opts.onProgress);
  try {
    const s = ensureSherpa();
    const rec = await getRecognizer();
    // Electron >= 21 禁止 NAPI 外部缓冲区；显式关掉，否则打包版会报 "External buffers are not allowed"
    const wave = s.readWave(wav, false);
    const rate = wave.sampleRate || 16000;
    const total = wave.samples.length;
    const chunk = Math.max(8000, Math.round(rate * 30));
    const parts = [];
    const segments = [];
    let offset = 0;
    let idx = 0;
    while (offset < total) {
      idx++;
      const end = Math.min(total, offset + chunk);
      const slice = wave.samples.subarray(offset, end);
      if (opts.onProgress) opts.onProgress(`正在离线转写第 ${idx} 段（${(offset / rate).toFixed(0)}s - ${(end / rate).toFixed(0)}s）…`);
      const st = rec.createStream();
      st.acceptWaveform({ samples: slice, sampleRate: rate });
      await rec.decodeAsync(st);
      const res = rec.getResult(st);
      const text = String(res.text || '').trim();
      if (text) {
        parts.push(text);
        segments.push({ start: offset / rate, end: end / rate, text });
      }
      offset = end;
    }
    const text = parts.join('').replace(/\s+/g, ' ').trim();
    return {
      ok: true,
      text,
      segments,
      duration: total / rate,
      engine: 'sherpa-onnx / Paraformer 中文离线模型',
      model: path.basename(ASR_MODEL),
      kind: isVideo(filePath) ? 'video' : 'audio',
      elapsedMs: Date.now() - t0,
      file: path.basename(filePath)
    };
  } finally {
    try { fs.unlinkSync(wav); } catch (_) {}
  }
}

/**
 * 本地 TTS：Windows 自带 System.Speech（离线，不联网）。
 * 输出 .wav 或 .mp3（mp3 由内置 ffmpeg 转码）。
 */
async function tts(text, outFile, opts) {
  opts = opts || {};
  const clean = String(text || '').replace(/\r/g, '').trim();
  if (!clean) throw new Error('要朗读的文字是空的');
  if (clean.length > 20000) throw new Error('文字太长（超过 2 万字），请分段生成');
  const wav = /\.mp3$/i.test(outFile) ? safeTemp('tts') + '.wav' : outFile;
  const txt = safeTemp('tts-text') + '.txt';
  const ps1 = safeTemp('tts') + '.ps1';
  fs.writeFileSync(txt, clean, 'utf8');
  const q = (s) => "'" + String(s).replace(/'/g, "''") + "'";
  const script = [
    '$ErrorActionPreference = "Stop"',
    'Add-Type -AssemblyName System.Speech',
    'if (-not (Test-Path ' + q(wav) + ')) { New-Item -ItemType Directory -Force -Path ' + q(path.dirname(wav)) + ' | Out-Null }',
    '$t = [IO.File]::ReadAllText(' + q(txt) + ', [Text.Encoding]::UTF8)',
    '$sp = New-Object System.Speech.Synthesis.SpeechSynthesizer',
    opts.rate ? '$sp.Rate = ' + Math.max(-10, Math.min(10, Number(opts.rate) || 0)) : '$sp.Rate = 0',
    opts.volume ? '$sp.Volume = ' + Math.max(0, Math.min(100, Number(opts.volume) || 100)) : '$sp.Volume = 100',
    opts.voice ? '$sp.SelectVoice(' + q(String(opts.voice)) + ')' : '',
    '$sp.SetOutputToWaveFile(' + q(wav) + ')',
    '$sp.Speak($t)',
    '$sp.Dispose()',
  ].join('\r\n');
  fs.writeFileSync(ps1, script, 'utf8');
  const ps = path.join(process.env.SystemRoot || 'C:\\Windows', 'System32', 'WindowsPowerShell', 'v1.0', 'powershell.exe');
  const r = await run(fs.existsSync(ps) ? ps : 'powershell.exe', ['-NoProfile', '-NonInteractive', '-ExecutionPolicy', 'Bypass', '-File', ps1], 10 * 60 * 1000);
  try { fs.unlinkSync(ps1); } catch (_) {}
  try { fs.unlinkSync(txt); } catch (_) {}
  if (!r.ok || !fs.existsSync(wav)) throw new Error('语音合成失败：' + ((r.stderr || r.error || '').split(/\r?\n/).filter(Boolean).slice(-3).join(' | ') || '未知错误'));
  if (wav !== outFile) {
    const c = await run(ffmpegPath, ['-hide_banner', '-nostdin', '-y', '-i', wav, '-codec:a', 'libmp3lame', '-q:a', '4', outFile]);
    try { fs.unlinkSync(wav); } catch (_) {}
    if (!c.ok || !fs.existsSync(outFile)) throw new Error('转 mp3 失败：' + (c.stderr || c.error || ''));
  }
  return { ok: true, file: outFile, chars: clean.length, bytes: fs.statSync(outFile).size, engine: 'Windows System.Speech（离线）' };
}

/** 读媒体信息：时长、分辨率、编码、是否有音轨。 */
async function probe(file) {
  if (!fs.existsSync(file)) throw new Error('文件不存在：' + file);
  const r = await run(ffmpegPath, ['-hide_banner', '-i', file], 60000);
  const text = (r.stderr || '') + '\n' + (r.stdout || '');
  const dur = text.match(/Duration:\s*(\d{2}):(\d{2}):(\d{2})\.(\d{2})/);
  const video = text.match(/Stream\s*#\d+:\d+.*?Video:\s*([^,\s]+).*?(\d{2,5})x(\d{2,5})/);
  const audio = text.match(/Stream\s*#\d+:\d+.*?Audio:\s*([^,\s]+)/);
  const duration = dur ? (+dur[1] * 3600 + +dur[2] * 60 + +dur[3] + (+dur[4]) / 100) : 0;
  return {
    ok: !!dur, file, duration, hasVideo: !!video, hasAudio: !!audio,
    videoCodec: video ? video[1] : '', width: video ? +video[2] : 0, height: video ? +video[3] : 0,
    audioCodec: audio ? audio[1] : '', kind: video ? 'video' : (audio ? 'audio' : 'unknown'),
    raw: text.split(/\r?\n/).filter(l => /Duration|Stream/.test(l)).slice(0, 6).join('\n')
  };
}

/** 按固定间隔抽帧，输出到 outDir，返回抽出的文件列表。 */
async function extractFrames(file, outDir, opts) {
  opts = opts || {};
  const interval = Math.max(0.5, Number(opts.interval) || 5);
  const max = Math.max(1, Math.min(200, Number(opts.max) || 20));
  fs.mkdirSync(outDir, { recursive: true });
  const r = await run(ffmpegPath, ['-hide_banner', '-nostdin', '-y', '-i', file,
    '-vf', 'fps=1/' + interval + ',scale=1280:-2', '-q:v', '3', '-frames:v', String(max),
    path.join(outDir, 'frame-%03d.jpg')], 30 * 60 * 1000);
  const frames = fs.readdirSync(outDir).filter(f => /^frame-\d+\.jpg$/i.test(f)).sort()
    .map(f => path.join(outDir, f));
  if (!frames.length) throw new Error('抽帧失败：' + ((r.stderr || r.error || '').split(/\r?\n/).filter(Boolean).slice(-3).join(' | ')));
  return { ok: true, count: frames.length, interval, dir: outDir, frames };
}

/** 用一张图和一段音频合成 mp4（本地 ffmpeg，不上传）。 */
async function makeVideo(image, audio, outFile, opts) {
  opts = opts || {};
  if (!fs.existsSync(image)) throw new Error('图片不存在：' + image);
  if (audio && !fs.existsSync(audio)) throw new Error('音频不存在：' + audio);
  const w = Math.max(2, (Number(opts.width) || 1280) & ~1);
  const h = Math.max(2, (Number(opts.height) || 720) & ~1);
  const args = ['-hide_banner', '-nostdin', '-y', '-loop', '1', '-i', image];
  if (audio) args.push('-i', audio);
  args.push('-t', String(Math.max(1, Number(opts.duration) || 30)),
    '-vf', `scale=${w}:${h}:force_original_aspect_ratio=decrease,pad=${w}:${h}:(ow-iw)/2:(oh-ih)/2,setsar=1`,
    '-c:v', 'libx264', '-preset', 'veryfast', '-tune', 'stillimage', '-pix_fmt', 'yuv420p');
  if (audio) args.push('-c:a', 'aac', '-b:a', '128k', '-shortest');
  args.push(outFile);
  const r = await run(ffmpegPath, args, 30 * 60 * 1000);
  if (!r.ok || !fs.existsSync(outFile)) throw new Error('合成视频失败：' + ((r.stderr || r.error || '').split(/\r?\n/).filter(Boolean).slice(-4).join(' | ')));
  return { ok: true, file: outFile, width: w, height: h, bytes: fs.statSync(outFile).size };
}

/** 文字 + 一张图 → 带旁白的 mp4：先本地 TTS，再和图片合成。 */
async function narrationVideo(text, image, outFile, opts) {
  const wav = safeTemp('narration') + '.wav';
  await tts(text, wav, opts);
  const p = await probe(wav);
  try {
    return await makeVideo(image, wav, outFile, Object.assign({}, opts, { duration: Math.max(1, p.duration) }));
  } finally {
    try { fs.unlinkSync(wav); } catch (_) {}
  }
}

module.exports = { isMedia, isVideo, transcribe, tts, probe, extractFrames, makeVideo, narrationVideo, getRecognizer, ASR_DIR, ffmpegPath };
