'use strict';

// 角色矩阵：把“主模型 + 专用子模型 + 外部生成服务”统一成可查询的事实表。
// UI 只读这里的真实文件状态，不再靠模型自述或固定文案判断“已配置”。
// 默认只做存在性/大小检查；哈希必须显式请求，避免每次打开设置都去读几 GB 文件。

const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const audioEngine = require('./audio-engine');
const diffusion = require('./diffusion');

const ROLE_DEFS = [
  {
    id: 'main', label: '主智能体', kind: 'chat', role: 'chat',
    desc: '对话、工具调用和代码任务。',
  },
  {
    id: 'search', label: '联网规划', kind: 'text', modelKey: 'searchModel', mmprojKey: 'searchMmproj',
    desc: '深度研究拆题与检索规划。', fallback: '',
  },
  {
    id: 'coder', label: '代码子任务', kind: 'text', modelKey: 'coderModel', mmprojKey: 'coderMmproj',
    desc: 'planner / coder / reviewer 的独立代码模型；留空复用主模型。', fallback: 'main',
  },
  {
    id: 'media', label: '辅助多模态', kind: 'mm', modelKey: 'auxModel', mmprojKey: 'auxMmproj',
    desc: '未单独配置视觉/语音/音乐时的公共后备。', fallback: '',
  },
  {
    id: 'vision', label: '视觉读取', kind: 'mm', modelKey: 'visionModel', mmprojKey: 'visionMmproj',
    desc: '图片、截图转文字与界面理解。', fallback: 'media',
  },
  {
    id: 'asr', label: '语音转写', kind: 'mm', modelKey: 'asrModel', mmprojKey: 'asrMmproj',
    desc: '音频、视频中的语音转文字。', fallback: 'media',
  },
  {
    id: 'translate', label: '翻译', kind: 'text', modelKey: 'translateModel', mmprojKey: 'translateMmproj',
    desc: '独立翻译模型；留空时复用主模型。', fallback: 'main',
  },
  {
    id: 'music', label: '音乐理解', kind: 'mm', modelKey: 'musicModel', mmprojKey: 'musicMmproj',
    desc: '听音频并描述曲风、乐器与歌词。', fallback: 'media',
  },
  {
    id: 'embed', label: '向量嵌入', kind: 'embed', modelKey: 'embeddingModel',
    desc: '知识库检索向量化。', fallback: '',
  },
  {
    id: 'rerank', label: '重排', kind: 'rerank', modelKey: 'rerankModel',
    desc: '知识库与检索结果重排。', fallback: '',
  },
  {
    id: 'tts', label: '语音合成', kind: 'tts', apiKey: 'ttsApiUrl', modelKey: 'ttsApiModel',
    desc: '本地 audio.cpp Qwen3-TTS、OpenAI 兼容语音接口，auto 时最后回退系统语音。', fallback: 'system',
  },
  {
    id: 'image', label: '图片生成', kind: 'image', apiKey: 'imageApiUrl', modelKey: 'imageApiModel',
    desc: '本地 stable-diffusion.cpp 扩散模型、SD WebUI 或在线 pollinations；与视觉读取完全分开。', fallback: '',
  },
  {
    id: 'video', label: '视频生成', kind: 'video',
    desc: '本地 stable-diffusion.cpp Wan/LTX 扩散；未配置时回退分镜合成。', fallback: 'storyboard',
  },
  {
    id: 'musicgen', label: '音乐生成', kind: 'api', apiKey: 'musicGenUrl', modelKey: 'musicGenModel',
    desc: '本地 audio.cpp（ACE Music / ACE-Step 等 GGUF），也可回退 MusicGen / 自建 HTTP 服务。', fallback: '',
  },
];

const AUX_ROLES = new Set(['media', 'search', 'vision', 'asr', 'translate', 'coder', 'music']);

function sval(settings, key) {
  return String((settings || {})[key] || '').trim();
}

function statFile(file) {
  if (!file) return { exists: false, bytes: 0, mtime: '' };
  try {
    const st = fs.statSync(file);
    if (!st.isFile()) return { exists: false, bytes: 0, mtime: '', error: '不是普通文件' };
    return { exists: true, bytes: st.size, mtime: st.mtime.toISOString() };
  } catch (e) {
    return { exists: false, bytes: 0, mtime: '', error: (e && e.code) || String(e) };
  }
}

function fmtBytes(n) {
  n = Number(n) || 0;
  if (n >= 1024 ** 3) return (n / 1024 ** 3).toFixed(2) + ' GB';
  if (n >= 1024 ** 2) return (n / 1024 ** 2).toFixed(1) + ' MB';
  if (n >= 1024) return (n / 1024).toFixed(1) + ' KB';
  return n + ' B';
}

function isHashable(file) {
  return !!file && fs.existsSync(file) && statFile(file).exists;
}

function sha256File(file) {
  return new Promise((resolve, reject) => {
    const started = Date.now();
    const hash = crypto.createHash('sha256');
    const stream = fs.createReadStream(file);
    stream.on('data', chunk => hash.update(chunk));
    stream.on('error', reject);
    stream.on('end', () => resolve({ ok: true, path: file, bytes: statFile(file).bytes, sha256: hash.digest('hex').toUpperCase(), ms: Date.now() - started }));
  });
}

function roleFallback(settings, def) {
  if (!def.fallback) return null;
  if (def.fallback === 'media') {
    return sval(settings, 'auxModel') ? { role: 'media', label: '辅助多模态' } : null;
  }
  if (def.fallback === 'main') {
    return sval(settings, 'chatModel') || sval(settings, 'remoteModel') ? { role: 'main', label: '主智能体' } : null;
  }
  if (def.fallback === 'system') return { role: 'system', label: '系统语音' };
  return null;
}

function inspectOne(settings, def, opts) {
  const s = settings || {};
  const o = opts || {};
  const aux = o.auxStatus || {};
  const base = {
    id: def.id,
    label: def.label,
    kind: def.kind,
    desc: def.desc,
    role: def.role || def.id,
  };

  if (def.id === 'main') {
    const engine = o.engine || {};
    const model = sval(s, 'chatModel') || sval(s, 'remoteModel');
    const st = statFile(model);
    return Object.assign(base, {
      configured: !!model,
      engineId: engine.activeId || '',
      engineLabel: engine.label || '',
      transport: engine.transport || '',
      model,
      modelName: model ? path.basename(model) : '',
      exists: st.exists,
      bytes: st.bytes,
      sizeText: fmtBytes(st.bytes),
      status: st.exists ? 'ready' : (model ? 'missing' : 'unconfigured'),
      warnings: model && !st.exists ? ['主模型文件不存在'] : [],
      fallback: null,
      service: null,
    });
  }

  if (def.id === 'tts') {
    const engine = sval(s, 'ttsEngine') || 'auto';
    const url = sval(s, def.apiKey);
    const model = sval(s, def.modelKey);
    const local = audioEngine.speechStatus(s, 'tts');
    let status = 'system';
    let note = '';
    let warnings = [];
    if (local.ready && (engine === 'auto' || engine === 'local')) {
      status = 'ready';
      note = '本地 audio.cpp · ' + path.basename(local.model);
    } else if (engine === 'local') {
      status = 'missing-config';
      note = local.reason || '本地语音合成模型未就绪';
      warnings.push(note);
    } else if (engine === 'api') {
      status = url ? 'api-ready' : 'missing-config';
      if (!url) warnings.push('语音合成选择了 API，但没有填写接口地址');
    } else if (engine === 'sapi') {
      status = 'system';
      note = 'Windows 离线语音';
    } else {
      status = url ? 'api-ready' : 'system';
      note = url ? 'TTS API' : 'Windows 离线语音';
    }
    return Object.assign(base, {
      configured: status === 'ready' || status === 'api-ready',
      engine: local.ready && (engine === 'auto' || engine === 'local') ? 'local' : engine,
      apiUrl: url,
      model: local.ready && (engine === 'auto' || engine === 'local') ? local.model : model,
      exists: local.ready && (engine === 'auto' || engine === 'local'),
      bytes: local.ready ? (() => { try { return fs.statSync(local.model).size; } catch (_) { return 0; } })() : 0,
      sizeText: local.ready ? (() => { try { return fmtBytes(fs.statSync(local.model).size); } catch (_) { return ''; } })() : '',
      status,
      note,
      warnings,
      fallback: roleFallback(s, def),
    });
  }

  if (def.id === 'asr') {
    const engine = sval(s, 'asrEngine') || 'auto';
    const local = audioEngine.speechStatus(s, 'asr');
    if (local.ready && (engine === 'auto' || engine === 'local')) {
      const st = statFile(local.model);
      return Object.assign(base, {
        configured: true,
        engine: 'local',
        model: local.model,
        modelName: path.basename(local.model),
        mmproj: '',
        mmprojName: '',
        exists: st.exists,
        bytes: st.bytes,
        sizeText: fmtBytes(st.bytes),
        status: 'ready',
        note: '本地 audio.cpp · ' + path.basename(local.model),
        warnings: [],
        fallback: roleFallback(s, def),
        hashable: st.exists,
      });
    }
    if (engine === 'local') {
      return Object.assign(base, {
        configured: false,
        engine: 'local',
        model: local.model,
        exists: false,
        bytes: 0,
        sizeText: '',
        status: 'missing-config',
        note: local.reason || '本地语音转写模型未就绪',
        warnings: [local.reason || '本地语音转写模型未就绪'],
        fallback: null,
      });
    }
  }

  if (def.id === 'image') {
    const engine = sval(s, 'imageEngine') || 'auto';
    const url = sval(s, 'imageApiUrl');
    const model = sval(s, 'imageApiModel');
    const diff = o.diffusion || null;
    const localDiff = diff && diff.available && (engine === 'local' || engine === 'auto');
    const hasLocal = (engine === 'sdwebui' || engine === 'auto') && /^https?:\/\//i.test(url);
    const online = engine === 'pollinations' || (engine === 'auto' && s.imageFallback !== false);
    let status = 'unconfigured';
    let note = '';
    if (localDiff) { status = 'ready'; note = '本地扩散 stable-diffusion.cpp · ' + (diff.model ? path.basename(diff.model) : ''); }
    else if (hasLocal) { status = 'api-ready'; note = '本地 SD WebUI'; }
    else if (online) { status = 'api-ready'; note = '在线 pollinations（提示词会发送到该服务）'; }
    else if (engine === 'local') { status = 'missing-config'; note = '本地扩散：' + ((diff && diff.reason) || '未配置运行时或模型'); }
    else if (engine === 'sdwebui') { status = 'missing-config'; note = '选择了 SD WebUI，但没有填写服务地址'; }
    return Object.assign(base, {
      configured: status === 'api-ready' || status === 'ready',
      engine: localDiff ? 'local' : engine,
      apiUrl: url,
      model: localDiff ? diff.model : model,
      exists: localDiff ? true : null,
      bytes: localDiff && diff.model ? (() => { try { return fs.statSync(diff.model).size; } catch (_) { return 0; } })() : 0,
      sizeText: localDiff && diff.model ? (() => { try { return fmtBytes(fs.statSync(diff.model).size); } catch (_) { return ''; } })() : '',
      status,
      note,
      warnings: status === 'missing-config' ? [note] : [],
      fallback: null,
    });
  }

  if (def.id === 'video') {
    const v = diffusion.videoStatus(s);
    const engine = sval(s, 'videoEngine') || 'auto';
    let status = 'unconfigured';
    let note = '';
    if (v.available && (engine === 'auto' || engine === 'local')) {
      status = 'ready';
      note = '本地视频扩散 ' + v.family.toUpperCase() + ' · ' + path.basename(v.model);
    } else if (engine === 'storyboard') {
      status = 'system';
      note = '分镜合成：图片 + 语音 + ffmpeg';
    } else if (engine === 'local') {
      status = 'missing-config';
      note = '本地视频扩散：' + v.reason;
    } else {
      status = 'system';
      note = '未配置本地视频模型，自动回退分镜合成';
    }
    return Object.assign(base, {
      configured: status === 'ready' || status === 'system',
      engine: status === 'ready' ? 'local' : 'storyboard',
      model: v.model || '',
      exists: v.available,
      bytes: v.model ? (() => { try { return fs.statSync(v.model).size; } catch (_) { return 0; } })() : 0,
      sizeText: v.model ? (() => { try { return fmtBytes(fs.statSync(v.model).size); } catch (_) { return ''; } })() : '',
      status,
      note,
      warnings: status === 'missing-config' ? [note] : [],
      fallback: 'storyboard',
      hashable: Boolean(v.model),
      mmHashable: false,
    });
  }

  if (def.id === 'musicgen') {
    const url = sval(s, def.apiKey);
    const model = sval(s, def.modelKey);
    const localAudio = o.audio || null;
    const audioCppReady = Boolean(localAudio && localAudio.ready);
    const pythonReady = Boolean(localAudio && localAudio.python && localAudio.python.ready);
    const engine = sval(s, 'musicGenEngine') || 'auto';
    if ((audioCppReady || pythonReady) && (engine === 'auto' || engine === 'local' || engine === 'audiocpp' || engine === 'python')) {
      const isCpp = audioCppReady && engine !== 'python';
      return Object.assign(base, {
        configured: true,
        engine: isCpp ? 'local' : 'musicgen',
        apiUrl: '',
        model: isCpp ? localAudio.model : (localAudio.python && localAudio.python.modelDir) || '',
        exists: true,
        bytes: 0,
        sizeText: '',
        status: 'ready',
        note: isCpp ? '本地 audio.cpp · ' + path.basename(localAudio.model) : '本地 MusicGen · ' + path.basename(localAudio.python.modelDir),
        warnings: [],
        fallback: url ? 'http' : null,
      });
    }
    if (engine === 'local' || engine === 'audiocpp' || engine === 'python') {
      return Object.assign(base, {
        configured: false,
        engine: 'local',
        apiUrl: '',
        model: localAudio ? localAudio.model : '',
        exists: false,
        bytes: 0,
        sizeText: '',
        status: 'missing-config',
        note: (localAudio && localAudio.reason) || (localAudio && localAudio.python && localAudio.python.reason) || '本地音乐引擎缺失',
        warnings: [(localAudio && localAudio.reason) || '本地音乐引擎未就绪'],
        fallback: null,
      });
    }
    return Object.assign(base, {
      configured: !!url,
      engine: url ? 'api' : 'auto',
      apiUrl: url,
      model,
      exists: null,
      bytes: 0,
      sizeText: '',
      status: url ? 'api-ready' : 'unconfigured',
      warnings: url ? [] : ['本地 audio.cpp 未就绪，也没有 HTTP 音乐服务地址；音乐理解仍可用'],
      fallback: null,
    });
  }

  const model = sval(s, def.modelKey);
  const mmprojKey = def.mmprojKey || '';
  const mmproj = mmprojKey ? sval(s, mmprojKey) : '';
  const modelStat = statFile(model);
  const mmStat = mmprojKey ? statFile(mmproj) : { exists: false, bytes: 0 };
  const needMm = !!mmprojKey && ['mm'].includes(def.kind);
  const warnings = [];
  let status = 'unconfigured';
  if (model) {
    if (!modelStat.exists) {
      status = 'missing';
      warnings.push('模型文件不存在：' + model);
    } else {
      status = 'ready';
    }
    if (needMm) {
      if (!mmproj) {
        warnings.push('没有配置 mmproj；图片/音频输入可能无法工作');
        if (status === 'ready') status = 'warning';
      } else if (!mmStat.exists) {
        warnings.push('mmproj 文件不存在：' + mmproj);
        if (status === 'ready') status = 'warning';
      }
    }
    if (!/\.gguf$/i.test(model)) warnings.push('模型文件不是 .gguf');
  }
  const au = aux[def.id];
  const running = !!(au && au.ok);
  // searchEngine 是搜索源（bing/so/ddg），不是推理引擎，不能在角色矩阵里冒充模型引擎。
  const engineName = ['vision', 'asr', 'translate', 'coder', 'music'].includes(def.id)
    ? (sval(s, def.id + 'Engine') || 'auto')
    : '';
  return Object.assign(base, {
    configured: !!model,
    engine: engineName,
    model,
    modelName: model ? path.basename(model) : '',
    mmproj,
    mmprojName: mmproj ? path.basename(mmproj) : '',
    exists: modelStat.exists,
    bytes: modelStat.bytes,
    sizeText: fmtBytes(modelStat.bytes),
    mmExists: mmStat.exists,
    mmBytes: Number(mmStat.bytes) || 0,
    mmSizeText: needMm && Number(mmStat.bytes) > 0 ? fmtBytes(Number(mmStat.bytes)) : '',
    port: Number(s[def.id + 'Port']) || (def.id === 'media' ? 18081 : def.id === 'search' ? 18082 : def.id === 'vision' ? 18083 : def.id === 'asr' ? 18084 : def.id === 'translate' ? 18085 : def.id === 'coder' ? 18087 : def.id === 'music' ? 18086 : 0),
    running,
    service: running ? { port: au.port, model: au.model, base: au.base } : null,
    status: running ? 'running' : status,
    warnings,
    fallback: roleFallback(s, def),
    hashable: modelStat.exists,
    mmHashable: needMm ? mmStat.exists : false,
  });
}

function list(settings, opts) {
  const o = opts || {};
  const items = ROLE_DEFS.map(def => inspectOne(settings, def, o));
  const counts = { ready: 0, running: 0, warning: 0, missing: 0, unconfigured: 0, api: 0, system: 0 };
  for (const it of items) {
    if (it.status === 'ready') counts.ready++;
    else if (it.status === 'running') counts.running++;
    else if (it.status === 'warning') counts.warning++;
    else if (it.status === 'missing') counts.missing++;
    else if (it.status === 'unconfigured') counts.unconfigured++;
    else if (it.status === 'api-ready') counts.api++;
    else if (it.status === 'system') counts.system++;
  }
  return {
    roles: items,
    counts,
    total: items.length,
    checkedAt: new Date().toISOString(),
    note: '文件就绪不等于已加载；运行态以服务探测为准。',
  };
}

function findRole(id) {
  return ROLE_DEFS.find(r => r.id === String(id || '')) || null;
}

async function hash(settings, roleId, which) {
  const def = findRole(roleId);
  if (!def) throw new Error('未知角色：' + roleId);
  const s = settings || {};
  const isMm = which === 'mmproj';
  const file = sval(s, isMm ? def.mmprojKey : def.modelKey);
  if (!file) throw new Error((isMm ? 'mmproj' : '模型') + '未配置');
  if (!isHashable(file)) throw new Error('文件不存在：' + file);
  return sha256File(file);
}

module.exports = { ROLE_DEFS, list, hash, sha256File, statFile, fmtBytes };
