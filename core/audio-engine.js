'use strict';

// 本地音频生成运行时：audio.cpp（C++/ggml，无 Python 依赖）。
// 只负责“发现运行时、扫描模型、拼真实 CLI、执行并落盘”，不伪造音频。
const fs = require('fs');
const os = require('os');
const path = require('path');
const { spawn } = require('child_process');

const AUDIO_FAMILIES = ['ace_music', 'ace_step', 'stable_audio', 'heartmula', 'minimax_music3', 'soulx_singer', 'yue2'];
const FAMILY_LABELS = {
  ace_music: 'ACE Music V1 Flash（描述+歌词→歌曲/纯音乐）',
  ace_step: 'ACE-Step 1.5（文本→音乐/编辑/翻唱）',
  stable_audio: 'Stable Audio（文本→音乐/音效）',
  heartmula: 'HeartMuLa（歌词+标签→歌曲）',
  minimax_music3: 'MiniMax Music 3（长描述+歌词→歌曲）',
  soulx_singer: 'SoulX-Singer（歌词+参考声→演唱）',
  yue2: 'YuE2（歌词/风格→歌曲）',
};

const ASR_FAMILIES = ['qwen3_asr', 'sensevoice', 'whisper', 'parakeet'];
const TTS_FAMILIES = ['qwen3_tts', 'cosyvoice3', 'chatterbox', 'kokoro_tts', 'piper_tts', 'moss_tts', 'f5_tts', 'xtts_v2', 'zipvoice'];
const SPEECH_LABELS = {
  asr: '语音转写',
  tts: '语音合成',
};

function appRoot() { return path.resolve(__dirname, '..'); }

function defaultRuntimeDir() {
  return path.join(appRoot(), 'runtime', 'audio');
}

function runtimeDir(settings) {
  const s = settings || {};
  const configured = String(s.musicLocalRuntime || '').trim();
  if (configured) return path.resolve(configured);
  return defaultRuntimeDir();
}

function cliPath(settings) {
  const dir = runtimeDir(settings);
  for (const name of ['audiocpp_cli.exe', 'audiocpp_cli']) {
    const p = path.join(dir, name);
    if (fs.existsSync(p)) return p;
  }
  return '';
}

const MODEL_EXT = new Set(['.gguf', '.safetensors', '.bin']);

function scanModels(settings) {
  const dirs = [];
  const configured = String((settings || {}).musicLocalModelDir || '').trim();
  if (configured) dirs.push(path.resolve(configured));
  dirs.push(path.join(appRoot(), 'models', 'music'));
  const root = path.join(path.dirname(appRoot()), 'dl', 'music');
  dirs.push(root);
  const seen = new Set();
  const out = [];
  for (const dir of dirs) {
    let ents = [];
    try { ents = fs.readdirSync(dir, { withFileTypes: true }); } catch (_) { continue; }
    for (const ent of ents) {
      if (!ent.isFile()) continue;
      const p = path.join(dir, ent.name);
      if (seen.has(p.toLowerCase())) continue;
      seen.add(p.toLowerCase());
      const ext = path.extname(ent.name).toLowerCase();
      if (!MODEL_EXT.has(ext)) continue;
      let size = 0;
      try { size = fs.statSync(p).size; } catch (_) { continue; }
      if (size < 64 * 1024 * 1024) continue;
      out.push({ path: p, name: ent.name, size });
    }
  }
  return out.sort((a, b) => b.size - a.size);
}

function resolveModel(settings) {
  const configured = String((settings || {}).musicLocalModel || '').trim();
  if (configured) {
    const p = path.resolve(configured);
    if (fs.existsSync(p)) return p;
    return '';
  }
  const scan = scanModels(settings);
  return scan.length ? scan[0].path : '';
}

function speechKeys(kind) {
  if (kind === 'asr') return { runtime: 'asrLocalRuntime', model: 'asrLocalModel', dir: 'asrLocalModelDir', family: 'asrLocalFamily', backend: 'asrLocalBackend', familyDefault: 'qwen3_asr', label: '语音转写' };
  return { runtime: 'ttsLocalRuntime', model: 'ttsLocalModel', dir: 'ttsLocalModelDir', family: 'ttsLocalFamily', backend: 'ttsLocalBackend', familyDefault: 'qwen3_tts', label: '语音合成' };
}

function speechRuntimeDir(settings, kind) {
  const keys = speechKeys(kind);
  const configured = String((settings || {})[keys.runtime] || '').trim();
  if (configured) return path.resolve(configured);
  return runtimeDir(settings);
}

function speechCliPath(settings, kind) {
  const dir = speechRuntimeDir(settings, kind);
  for (const name of ['audiocpp_cli.exe', 'audiocpp_cli']) {
    const p = path.join(dir, name);
    if (fs.existsSync(p)) return p;
  }
  return '';
}

function speechModelDirs(settings, kind) {
  const keys = speechKeys(kind);
  const dirs = [];
  const configured = String((settings || {})[keys.dir] || '').trim();
  if (configured) return [path.resolve(configured)];
  dirs.push(path.join(appRoot(), 'models', kind));
  // 便携布局：D:\codeagent\pc 与 D:\codeagent\dl 同级；用户目录也可放模型。
  dirs.push(path.join(path.dirname(appRoot()), 'dl', kind));
  const home = String((settings || {}).modelDir || '').trim();
  if (home) dirs.push(path.join(path.resolve(home), kind));
  return Array.from(new Set(dirs));
}

function scanSpeechModels(settings, kind) {
  const out = [];
  const seen = new Set();
  const want = kind === 'asr' ? /(^|[^a-z])asr|whisper|sensevoice|parakeet/i : /(^|[^a-z])tts|cosyvoice|chatterbox|kokoro|piper|zipvoice/i;
  for (const dir of speechModelDirs(settings, kind)) {
    let ents = [];
    try { ents = fs.readdirSync(dir, { withFileTypes: true }); } catch (_) { continue; }
    for (const ent of ents) {
      if (!ent.isFile()) continue;
      const p = path.join(dir, ent.name);
      if (seen.has(p.toLowerCase())) continue;
      seen.add(p.toLowerCase());
      if (path.extname(ent.name).toLowerCase() !== '.gguf') continue;
      if (!want.test(ent.name)) continue;
      let size = 0;
      try { size = fs.statSync(p).size; } catch (_) { continue; }
      if (size < 64 * 1024 * 1024) continue;
      out.push({ path: p, name: ent.name, size });
    }
  }
  return out.sort((a, b) => b.size - a.size);
}

function resolveSpeechModel(settings, kind) {
  const keys = speechKeys(kind);
  const configured = String((settings || {})[keys.model] || '').trim();
  if (configured) {
    const p = path.resolve(configured);
    if (fs.existsSync(p)) return p;
    return '';
  }
  const scan = scanSpeechModels(settings, kind);
  return scan.length ? scan[0].path : '';
}

function speechStatus(settings, kind) {
  const s = settings || {};
  const keys = speechKeys(kind);
  const cli = speechCliPath(s, kind);
  const model = resolveSpeechModel(s, kind);
  let reason = '';
  if (!cli) reason = '未找到 audiocpp_cli.exe；请把 audio.cpp Windows 运行时解压到 ' + speechRuntimeDir(s, kind);
  else if (!model) reason = '未选择或未找到' + keys.label + '模型（.gguf）';
  return {
    ready: Boolean(cli && model),
    kind,
    cli,
    runtimeDir: speechRuntimeDir(s, kind),
    model,
    modelDir: String(s[keys.dir] || '').trim(),
    family: String(s[keys.family] || keys.familyDefault),
    backend: String(s[keys.backend] || 'auto'),
    reason,
  };
}

function runtimeThreads(settings, kind) {
  const keys = speechKeys(kind);
  const configured = Number((settings || {})[keys.model === 'asrLocalModel' ? 'asrLocalThreads' : 'ttsLocalThreads']) || 0;
  if (configured > 0) return configured;
  // 不人为压线程数：目标机有多少可并行核心就用多少；audio.cpp 自己会按后端调度。
  return Math.max(1, typeof os.availableParallelism === 'function' ? os.availableParallelism() : os.cpus().length);
}

function speechBackend(settings, kind) {
  const keys = speechKeys(kind);
  const b = String((settings || {})[keys.backend] || 'auto');
  return b === 'auto' ? 'best' : b;
}

function status(settings) {
  const s = settings || {};
  const cli = cliPath(s);
  const model = resolveModel(s);
  let reason = '';
  if (!cli) reason = '未找到 audiocpp_cli.exe；请把 audio.cpp Windows 运行时解压到 ' + runtimeDir(s);
  else if (!model) reason = '未选择或未找到音乐模型（.gguf）';
  return {
    ready: Boolean(cli && model),
    cli,
    runtimeDir: runtimeDir(s),
    model,
    modelDir: String(s.musicLocalModelDir || '').trim(),
    family: String(s.musicLocalFamily || 'ace_music'),
    backend: String(s.musicLocalBackend || 'auto'),
    reason,
  };
}

function resolveBackend(settings) {
  const b = String((settings || {}).musicLocalBackend || 'auto');
  if (b === 'auto') return 'best'; // 让 audio.cpp 按设备自动选后端，不用固定 CPU 限制性能
  return b;
}

function autoTimeoutSec(durationSec, settings) {
  const configured = Number((settings || {}).musicLocalTimeoutSec);
  if (configured > 0) return configured;
  const d = Math.max(1, Number(durationSec) || 30);
  // CPU 上 ACE Music 的实测 RTF 约 20~30；给足余量，不设人为上限。
  return Math.max(600, Math.ceil(d * 90));
}

function buildArgs(args, settings, outPath) {
  const model = resolveModel(settings);
  const family = String(args.family || (settings || {}).musicLocalFamily || 'ace_music');
  const duration = Math.max(0.1, Number(args.duration) || Number((settings || {}).musicLocalDurationSec) || 30);
  const argv = [
    '--task', 'gen', '--family', family, '--model', model,
    '--backend', resolveBackend(settings), '--threads', String(Math.max(1, Number(args.threads) || Number((settings || {}).musicLocalThreads) || 8)),
    '--text', String(args.prompt || ''),
  ];
  const lyrics = String(args.lyrics || (settings || {}).musicLocalLyrics || '').trim();
  if (family === 'ace_step') {
    argv.push('--task-route', 'text2music', '--duration-seconds', String(duration));
    if (lyrics) argv.push('--lyrics', lyrics);
  } else {
    argv.push('--request-option', 'duration_sec=' + duration);
    if (lyrics) argv.push('--request-option', 'lyrics=' + lyrics);
  }
  const steps = Number(args.steps || (settings || {}).musicLocalSteps || 0);
  if (steps > 0) argv.push('--request-option', 'num_inference_steps=' + steps);
  if (settings.musicLocalMemSaver !== false) argv.push('--session-option', 'mem_saver=true');
  argv.push('--out', outPath);
  return { argv, family, duration, model };
}

function inferSpeechFamily(kind, modelPath) {
  const n = path.basename(String(modelPath || '')).toLowerCase();
  if (kind === 'asr') {
    if (/qwen3[-_]?asr/.test(n)) return 'qwen3_asr';
    if (/whisper/.test(n)) return 'whisper';
    if (/sensevoice/.test(n)) return 'sensevoice';
    if (/parakeet/.test(n)) return 'parakeet';
    return '';
  }
  if (/qwen3[-_]?tts/.test(n)) return 'qwen3_tts';
  if (/cosyvoice/.test(n)) return 'cosyvoice3';
  if (/chatterbox/.test(n)) return 'chatterbox';
  if (/kokoro/.test(n)) return 'kokoro_tts';
  if (/piper/.test(n)) return 'piper_tts';
  if (/zipvoice/.test(n)) return 'zipvoice';
  if (/f5[-_]?tts/.test(n)) return 'f5_tts';
  if (/xtts/.test(n)) return 'xtts_v2';
  return '';
}

function firstExisting(paths) {
  for (const p of paths) {
    const raw = String(p || '').trim();
    if (!raw) continue;
    try {
      const abs = path.resolve(raw);
      if (fs.existsSync(abs)) return abs;
    } catch (_) {}
  }
  return '';
}

function resolveAlignModel(settings, args) {
  const s = settings || {};
  const a = args || {};
  return firstExisting([
    a.alignModel,
    s.asrAlignModel,
    path.join(appRoot(), 'models', 'asr', 'qwen3-forced-aligner-0.6b-q8_0.gguf'),
    path.join(path.dirname(appRoot()), 'dl', 'qwen3-forced-aligner-0.6b', 'qwen3-forced-aligner-0.6b-q8_0.gguf'),
  ]);
}

function resolveVadModel(settings, args) {
  const s = settings || {};
  const a = args || {};
  return firstExisting([
    a.vadModel,
    s.asrVadModel,
    path.join(appRoot(), 'runtime', 'audio', 'assets', 'framework', 'models', 'silero_vad'),
  ]);
}

function buildSpeechArgs(kind, settings, args, paths) {
  const s = settings || {};
  const st = speechStatus(s, kind);
  const keys = speechKeys(kind);
  const configuredFamily = String(s[keys.family] || '').trim();
  const family = String(args.family || '').trim() ||
    ((configuredFamily && configuredFamily !== keys.familyDefault) ? configuredFamily : (inferSpeechFamily(kind, st.model) || configuredFamily || keys.familyDefault));
  const argv = [
    '--task', kind === 'asr' ? 'asr' : 'tts',
    '--family', family,
    '--model', st.model,
    '--backend', speechBackend(s, kind),
    '--threads', String(Math.max(1, Number(args.threads) || runtimeThreads(s, kind))),
  ];
  if (kind === 'asr') {
    argv.push('--audio', paths.audio);
    argv.push('--text-out', paths.textOut);
    if (paths.segmentsOut) argv.push('--segments-out', paths.segmentsOut);
    const lang = String(args.language || s.asrLanguage || '').trim();
    if (lang && lang !== 'auto') argv.push('--language', lang);
    // 词级时间戳不塞进 ASR 会话：当前运行时在 ASR 会话内加载对齐器会 ggml 断言崩溃，
    // 因此先出文字，再用独立的 align 任务对齐（见 runAlign）。
    if (paths.vadModel) {
      // VAD 分块走请求选项开关，模型路径是带角色前缀的会话选项；不传时运行时用内置 Silero VAD。
      argv.push('--request-option', 'audio_chunk_mode=vad');
      argv.push('--session-option', family + '.vad_model_path=' + paths.vadModel);
    }
  } else {
    argv.push('--text', String(args.text || ''));
    const lang = String(args.language || s.ttsLocalLanguage || 'zh').trim();
    if (lang && lang !== 'auto') argv.push('--language', lang);
    const voice = String(args.voice || s.ttsLocalVoice || 'serena').trim();
    if (voice) argv.push('--voice-id', voice);
    if (paths.refAudio) {
      argv.push('--voice-ref', paths.refAudio);
      if (paths.refText) argv.push('--reference-text', paths.refText);
    }
    const instruct = String(args.instruct || s.ttsLocalInstruct || '').trim();
    if (instruct) argv.push('--instruct', instruct);
    const speed = Number(args.speed || s.ttsLocalSpeed || 0);
    if (speed > 0 && Math.abs(speed - 1) > 1e-6 && family === 'cosyvoice3') argv.push('--request-option', 'speed=' + String(Math.max(0.25, Math.min(4, speed))));
    if (s.ttsLocalMemSaver !== false) argv.push('--session-option', 'mem_saver=true');
    argv.push('--out', paths.out);
  }
  return { argv, family, model: st.model, cli: st.cli, runtimeDir: st.runtimeDir };
}

function speechBackendOf(argv) {
  const i = Array.isArray(argv) ? argv.indexOf('--backend') : -1;
  return i >= 0 ? String(argv[i + 1] || '').toLowerCase() : '';
}

function needsCpuFallback(backend, logs) {
  const b = String(backend || '').toLowerCase();
  if (!b || b === 'cpu') return false;
  return /failed to allocate|out of device memory|outofmemory|erroroutofdevicememory|insufficient memory|device memory/i.test(String(logs || ''));
}

function runSpeechOnce(kind, plan, paths, outPath, timeoutSec, ws) {
  return new Promise(resolve => {
    let settled = false;
    const logs = [];
    const started = Date.now();
    const child = spawn(plan.cli, plan.argv, { cwd: ws, windowsHide: true });
    const timer = setTimeout(() => {
      if (settled) return;
      settled = true;
      try { child.kill(); } catch (_) {}
      resolve({ ok: false, error: SPEECH_LABELS[kind] + '超时（' + timeoutSec + ' 秒）', logs: logs.join('').slice(-4000), backend: speechBackendOf(plan.argv) });
    }, Math.max(30, timeoutSec) * 1000);
    const collect = d => { logs.push(String(d)); if (logs.join('').length > 30000) logs.shift(); };
    child.stdout.on('data', collect);
    child.stderr.on('data', collect);
    child.on('error', e => {
      if (settled) return;
      settled = true; clearTimeout(timer);
      resolve({ ok: false, error: 'audio.cpp 启动失败：' + e.message, logs: logs.join('').slice(-4000), backend: speechBackendOf(plan.argv) });
    });
    child.on('close', code => {
      if (settled) return;
      settled = true; clearTimeout(timer);
      const elapsedMs = Date.now() - started;
      if (code !== 0) {
        const raw = logs.join('');
        if (/failed to allocate|out of device memory|out of memory|insufficient memory/i.test(raw)) {
          const need = (raw.match(/failed to allocate (?:CPU )?buffer of size (\d+)/i) || [])[1];
          const needGB = need ? '（本次要分配 ' + (Number(need) / 1073741824).toFixed(1) + ' GB）' : '';
          resolve({ ok: false, error: SPEECH_LABELS[kind] + '内存不足' + needGB + '：退出码 ' + code + '。可以关闭其他占用内存的程序，或换更小的模型后重试。', logs: raw.slice(-4000), elapsedMs, backend: speechBackendOf(plan.argv), code });
          return;
        }
        resolve({ ok: false, error: SPEECH_LABELS[kind] + '失败（退出码 ' + code + '）', logs: raw.slice(-4000), elapsedMs, backend: speechBackendOf(plan.argv), code });
        return;
      }
      if (kind === 'tts') {
        let size = 0;
        try { size = fs.statSync(outPath).size; } catch (_) {}
        if (size < 1024) {
          resolve({ ok: false, error: '语音合成没有产出有效音频（' + size + ' B）', logs: logs.join('').slice(-4000), elapsedMs, backend: speechBackendOf(plan.argv) });
          return;
        }
        resolve({ ok: true, file: outPath, bytes: size, engine: 'audio.cpp · ' + plan.family, model: path.basename(plan.model), elapsedMs, backend: speechBackendOf(plan.argv), logs: logs.join('').slice(-3000) });
        return;
      }
      let text = '';
      try { text = fs.readFileSync(paths.textOut, 'utf8').trim(); } catch (_) {}
      let segments = [];
      try { segments = JSON.parse(fs.readFileSync(paths.segmentsOut, 'utf8')); } catch (_) {}
      try { fs.unlinkSync(paths.textOut); } catch (_) {}
      try { fs.unlinkSync(paths.segmentsOut); } catch (_) {}
      if (!text) {
        resolve({ ok: false, error: '语音识别没有返回文字', logs: logs.join('').slice(-4000), elapsedMs, backend: speechBackendOf(plan.argv) });
        return;
      }
      resolve({
        ok: true,
        text,
        segments: Array.isArray(segments) ? segments : (segments && Array.isArray(segments.segments) ? segments.segments : []),
        words: [],
        // 词级时间戳由 afterAsr 里的独立 align 任务补；这里先占位。
        wordTimestamps: false,
        vad: Boolean(paths.vadModel),
        engine: 'audio.cpp · ' + plan.family,
        model: path.basename(plan.model),
        elapsedMs,
        backend: speechBackendOf(plan.argv),
        logs: logs.join('').slice(-2000),
      });
    });
  });
}

function runAlign(settings, opts, ctx) {
  const s = settings || {};
  const alignModel = String(opts.alignModel || '');
  const audio = String(opts.audio || '');
  const text = String(opts.text || '');
  if (!alignModel || !audio || !text.trim()) return Promise.resolve({ ok: false, error: '对齐缺少模型、音频或文字' });
  const ws = path.resolve((ctx && ctx.workspace) || '.');
  const family = 'qwen3_forced_aligner';
  const argv = [
    '--task', 'align',
    '--family', family,
    '--model', alignModel,
    '--backend', speechBackend(s, 'asr'),
    '--threads', String(runtimeThreads(s, 'asr')),
    '--audio', audio,
    '--text', text,
  ];
  const lang = alignLanguage(opts.language || s.asrLanguage || '', text);
  if (lang) argv.push('--language', lang);
  const timeoutSec = Math.max(120, Number(opts.timeoutSec) || 600);
  const rate = wavSampleRate(audio);
  return new Promise(resolve => {
    let settled = false;
    const out = [];
    const err = [];
    const child = spawn(speechCliPath(s, 'asr'), argv, { cwd: ws, windowsHide: true });
    const timer = setTimeout(() => {
      if (settled) return;
      settled = true;
      try { child.kill(); } catch (_) {}
      resolve({ ok: false, error: '词级对齐超时（' + timeoutSec + ' 秒）' });
    }, timeoutSec * 1000);
    child.stdout.on('data', d => out.push(String(d)));
    child.stderr.on('data', d => err.push(String(d)));
    child.on('error', e => {
      if (settled) return;
      settled = true; clearTimeout(timer);
      resolve({ ok: false, error: '词级对齐启动失败：' + e.message });
    });
    child.on('close', code => {
      if (settled) return;
      settled = true; clearTimeout(timer);
      const logs = out.join('') + err.join('');
      const line = logs.split(/\r?\n/).reverse().find(l => /^\s*word_timestamps\s*=/.test(l));
      if (code !== 0 || !line) {
        resolve({ ok: false, error: '词级对齐失败（退出码 ' + code + '）', logs: logs.slice(-1500) });
        return;
      }
      let raw = [];
      try { raw = JSON.parse(line.slice(line.indexOf('=') + 1).trim()); } catch (_) { raw = []; }
      const words = (Array.isArray(raw) ? raw : []).map(w => ({
        word: String(w.word || ''),
        start: Number(w.start_sample || 0) / rate,
        end: Number(w.end_sample || 0) / rate,
      })).filter(w => w.word);
      if (!words.length) {
        resolve({ ok: false, error: '词级对齐没有返回词', logs: logs.slice(-1200) });
        return;
      }
      resolve({ ok: true, words, family, elapsedMs: 0, logs: logs.slice(-800) });
    });
  });
}

// 对齐任务必须显式给语言：设置里是 auto 时按文本里有没有中文来定，避免写死。
function alignLanguage(requested, text) {
  const r = String(requested || '').trim();
  if (r && r.toLowerCase() !== 'auto') return r;
  return /[\u3400-\u9fff]/.test(String(text || '')) ? 'zh' : 'en';
}

function wavSampleRate(file) {  try {
    const fd = fs.openSync(file, 'r');
    const head = Buffer.alloc(4096);
    const read = fs.readSync(fd, head, 0, head.length, 0);
    fs.closeSync(fd);
    const buf = head.slice(0, read);
    if (buf.slice(0, 4).toString('ascii') !== 'RIFF') return 16000;
    let offset = 12;
    while (offset + 8 <= buf.length) {
      const id = buf.toString('ascii', offset, offset + 4);
      const size = buf.readUInt32LE(offset + 4);
      if (id === 'fmt ' && offset + 16 <= buf.length) {
        const rate = buf.readUInt32LE(offset + 12);
        return rate > 0 ? rate : 16000;
      }
      offset += 8 + size + (size % 2);
    }
    return 16000;
  } catch (_) {
    return 16000;
  }
}

function runSpeech(kind, settings, args, ctx) {
  args = args || {};
  const st = speechStatus(settings, kind);
  if (!st.ready) return Promise.resolve({ ok: false, error: st.reason || SPEECH_LABELS[kind] + '引擎未就绪' });
  const s = settings || {};
  const ws = path.resolve((ctx && ctx.workspace) || '.');
  const runDir = path.join(os.tmpdir(), 'ai-coder-speech');
  fs.mkdirSync(runDir, { recursive: true });
  const stamp = Date.now() + '-' + Math.random().toString(16).slice(2, 8);
  const wordsEnabled = kind === 'asr' && (args.words != null ? args.words === true : s.asrLocalWords !== false);
  const alignModel = wordsEnabled ? resolveAlignModel(s, args) : '';
  const vadRequested = kind === 'asr' && (args.vad != null ? args.vad === true : s.asrLocalVad === true);
  const vadModel = vadRequested ? resolveVadModel(s, args) : '';
  if (vadRequested && !vadModel) {
    return Promise.resolve({ ok: false, error: '已开启 VAD，但没有找到 VAD 模型；请把 silero_vad 资源放到 runtime/audio/assets/framework/models/silero_vad，或在设置里指定路径。' });
  }
  const refRaw = String(args.refAudio || args.voiceRef || s.ttsLocalRefAudio || '').trim();
  let refAudio = '';
  if (kind === 'tts' && refRaw) {
    refAudio = path.isAbsolute(refRaw) ? path.resolve(refRaw) : path.resolve(ws, refRaw);
    if (!fs.existsSync(refAudio)) return Promise.resolve({ ok: false, error: '参考音频不存在：' + refRaw });
  }
  const refText = String(args.refText || args.referenceText || s.ttsLocalRefText || '').trim();
  const paths = {
    audio: args.audio || '',
    textOut: path.join(runDir, 'asr-' + stamp + '.txt'),
    segmentsOut: path.join(runDir, 'asr-' + stamp + '.json'),
    alignModel,
    vadModel,
    refAudio,
    refText,
    out: '',
  };
  let outPath = '';
  if (kind === 'tts') {
    const requested = String(args.path || 'tts.wav').replace(/\.(mp3|m4a|ogg|flac)$/i, '.wav');
    outPath = path.resolve(ws, requested);
    fs.mkdirSync(path.dirname(outPath), { recursive: true });
    paths.out = outPath;
  }
  const plan = buildSpeechArgs(kind, s, args, paths);
  const timeoutSec = Number(kind === 'asr' ? (args.timeoutSec || s.asrLocalTimeoutSec) : (args.timeoutSec || s.ttsLocalTimeoutSec)) ||
    (kind === 'asr'
      ? Math.max(600, Math.ceil((Number(args.audioDurationSec) || 60) * 6 + 180))
      : Math.max(300, Math.ceil(String(args.text || '').length * 4)));

  return runSpeechOnce(kind, plan, paths, outPath, timeoutSec, ws).then(first => {
    if (first.ok) return afterAsr(kind, s, args, ctx, first, alignModel, timeoutSec, ws);
    const backend = String(first.backend || '').toLowerCase();
    const logs = String(first.logs || '');
    if (!needsCpuFallback(backend, logs)) return first;

    // 显存不够时不让整个语音链路失败：保留 best 的探测结果，自动回退 CPU 再跑一次。
    const argv = plan.argv.slice();
    const idx = argv.indexOf('--backend');
    if (idx >= 0) argv[idx + 1] = 'cpu';
    if (kind === 'tts') { try { if (outPath) fs.unlinkSync(outPath); } catch (_) {} }
    try { fs.unlinkSync(paths.textOut); } catch (_) {}
    try { fs.unlinkSync(paths.segmentsOut); } catch (_) {}
    const cpuPlan = Object.assign({}, plan, { argv });
    return runSpeechOnce(kind, cpuPlan, paths, outPath, timeoutSec, ws).then(second => {
      if (second.ok) {
        second.fallback = 'GPU 后端分配失败，已自动回退 CPU';
        second.firstError = first.error;
        return afterAsr(kind, s, args, ctx, second, alignModel, timeoutSec, ws);
      }
      return second;
    });
  });
}

// ASR 出文字后，再用独立 align 任务补词级时间戳。失败不影响文字结果，但会明确标出原因。
function afterAsr(kind, settings, args, ctx, result, alignModel, timeoutSec, ws) {
  if (kind !== 'asr' || !alignModel || !result.ok) return result;
  return runAlign(settings, {
    alignModel,
    audio: args.audio || '',
    text: result.text || '',
    language: args.language || settings.asrLanguage || '',
    timeoutSec,
  }, ctx).then(al => {
    if (al.ok) {
      result.words = al.words;
      result.wordTimestamps = true;
      result.alignElapsedMs = al.elapsedMs;
      return result;
    }
    result.words = [];
    result.wordTimestamps = false;
    result.alignError = al.error || '词级对齐失败';
    result.logs = String(result.logs || '') + '\n' + String(al.logs || '');
    return result;
  });
}

function run(settings, args, ctx) {
  const st = status(settings);
  if (!st.ready) return Promise.resolve({ ok: false, output: st.reason || '本地音频引擎未就绪' });
  const ws = path.resolve((ctx && ctx.workspace) || '.');
  const requested = String(args.path || 'out/music.wav');
  const outDir = path.dirname(path.join(ws, requested));
  fs.mkdirSync(outDir, { recursive: true });
  const outPath = path.join(ws, requested.replace(/\.mp3$/i, '.wav').replace(/\.m4a$/i, '.wav'));
  const plan = buildArgs(args, settings, outPath);
  const timeoutSec = autoTimeoutSec(plan.duration, settings);
  return new Promise(resolve => {
    let settled = false;
    const logs = [];
    const child = spawn(st.cli, plan.argv, { cwd: ws, windowsHide: true });
    const timer = setTimeout(() => {
      if (settled) return;
      settled = true;
      try { child.kill(); } catch (_) {}
      resolve({ ok: false, output: '本地音乐生成超时（' + timeoutSec + ' 秒）。可调大 musicLocalTimeoutSec，或换更快的后端/机器。\n' + logs.slice(-3000) });
    }, timeoutSec * 1000);
    const collect = d => { logs.push(String(d)); if (logs.join('').length > 20000) logs.shift(); };
    child.stdout.on('data', collect);
    child.stderr.on('data', collect);
    child.on('error', e => {
      if (settled) return;
      settled = true; clearTimeout(timer);
      resolve({ ok: false, output: '本地音频引擎启动失败：' + e.message });
    });
    child.on('close', code => {
      if (settled) return;
      settled = true; clearTimeout(timer);
      let size = 0;
      try { size = fs.statSync(outPath).size; } catch (_) {}
      if (code !== 0 || size < 1024) {
        resolve({ ok: false, output: '本地音乐生成失败（退出码 ' + code + '，输出 ' + size + ' B）\n' + logs.join('').slice(-3000) });
        return;
      }
      resolve({
        ok: true,
        files: [path.relative(ws, outPath)],
        output: '本地音乐已生成：' + path.relative(ws, outPath) + '\n引擎：audio.cpp · ' + plan.family + '\n时长请求：' + plan.duration + ' 秒\n大小：' + (size / 1024 / 1024).toFixed(2) + ' MB\n耗时上限：' + timeoutSec + ' 秒',
        meta: { engine: 'audio.cpp', family: plan.family, duration: plan.duration, timeoutSec },
      });
    });
  });
}

module.exports = {
  AUDIO_FAMILIES, FAMILY_LABELS, ASR_FAMILIES, TTS_FAMILIES,
  appRoot, runtimeDir, cliPath, scanModels, resolveModel, status,
  speechRuntimeDir, speechCliPath, speechModelDirs, scanSpeechModels, resolveSpeechModel, speechStatus,
  resolveBackend, buildArgs, buildSpeechArgs, run, runSpeech, runAlign, speechBackendOf, needsCpuFallback,
};
