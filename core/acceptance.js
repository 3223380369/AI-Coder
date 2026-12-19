'use strict';

// 本机验收：把“换一台机器能不能直接干活”这件事一次性查清楚。
// 只读探测，不改任何设置；输出一份中文报告，同时回给界面。
const fs = require('fs');
const os = require('os');
const path = require('path');

const models = require('./models');
const advisor = require('./model-advisor');
const container = require('./container');
const enginePacks = require('./engine-packs');

function diskFreeGB(p) {
  try {
    const s = fs.statfsSync(p);
    return Math.round((s.bavail * s.bsize) / 1024 ** 3 * 10) / 10;
  } catch (_) { return null; }
}

function exists(p) { try { return fs.existsSync(p); } catch (_) { return false; } }

function pickExe(dir, names) {
  for (const n of names) if (exists(path.join(dir, n))) return path.join(dir, n);
  return '';
}

function runtimeSummary(settings) {
  const appRuntime = path.join(__dirname, '..', 'runtime');
  const configured = String((settings && settings.runtimeDir) || '').trim();
  // 主推理可能被引擎包接管（runtimeDir 指向包内），但语音、视频运行时始终跟着程序走，
  // 所以两处都要看，不能只认 runtimeDir。
  const roots = [];
  if (configured) roots.push(configured);
  if (!roots.includes(appRuntime)) roots.push(appRuntime);
  const out = { dir: configured || appRuntime, exists: true, llama: '', audio: '', diffusion: '', packs: [] };
  for (const base of roots) {
    if (!exists(base)) continue;
    if (!out.llama) out.llama = pickExe(base, ['llama-server.exe', 'llama-server']) || pickExe(path.join(base, 'llama'), ['llama-server.exe', 'llama-server']);
    if (!out.audio) out.audio = pickExe(base, ['audiocpp.exe', 'audiocpp', 'audiocpp_cli.exe', 'audiocpp_server.exe'])
      || pickExe(path.join(base, 'audio'), ['audiocpp_cli.exe', 'audiocpp_server.exe', 'audiocpp.exe', 'audiocpp']);
    if (!out.diffusion) out.diffusion = pickExe(path.join(base, 'sd'), ['sd.exe', 'sd', 'sd-cli.exe'])
      || pickExe(path.join(base, 'diffusion'), ['sd.exe', 'sd', 'sd-cli.exe']);
    // 引擎包目录：runtime/packs/<包名>/...
    const packsDir = path.join(base, 'packs');
    if (exists(packsDir) && !out.packs.length) {
      try {
        for (const name of fs.readdirSync(packsDir)) {
          const d = path.join(packsDir, name);
          out.packs.push({
            name,
            llama: !!pickExe(path.join(d, 'llama'), ['llama-server.exe', 'llama-server']),
            audio: !!pickExe(path.join(d, 'audio'), ['audiocpp_cli.exe', 'audiocpp_server.exe', 'audiocpp.exe', 'audiocpp']),
          });
        }
      } catch (_) {}
    }
  }
  return out;
}

function speechDirs(settings) {
  const s = settings || {};
  const probe = (dir, exts) => {
    const d = String(dir || '').trim();
    if (!d || !exists(d)) return { dir: d, count: 0 };
    let n = 0;
    try {
      for (const f of fs.readdirSync(d)) {
        if (!exts || exts.some(e => f.toLowerCase().endsWith(e))) n++;
      }
    } catch (_) {}
    return { dir: d, count: n };
  };
  return {
    asr: probe(s.asrLocalModelDir, ['.gguf', '.bin']),
    tts: probe(s.ttsLocalModelDir, ['.gguf', '.bin']),
    music: probe(s.musicLocalModelDir, ['.gguf', '.safetensors']),
  };
}

async function run(opts) {
  const o = opts || {};
  const settings = o.settings || {};
  const ws = String(o.workspace || settings.workspace || process.cwd());
  const hw = models.hardware();
  const gpu = hw.gpu || null;

  const rt = runtimeSummary(settings);
  const speech = speechDirs(settings);

  let packs = [];
  try { packs = (enginePacks.list(settings) || {}).packs || []; } catch (_) { packs = []; }
  let activePack = '';
  try { activePack = enginePacks.activePackId(settings) || ''; } catch (_) { activePack = ''; }

  let found = [];
  try { found = models.scanModels([settings.modelDir || 'D:/codeagent/dl'], { depth: 6, limit: 300 }) || []; } catch (_) { found = []; }

  let advice = null;
  try { advice = advisor.advise({ hardware: hw, gpu, models: found, profile: settings.modelProfile || 'auto' }); } catch (_) { advice = null; }

  let containers = { ok: false, reasons: [], backends: [] };
  try {
    const d = await container.detect();
    const list = (d.backends || []).filter(b => b && b.ready);
    containers = {
      ok: list.length > 0,
      reasons: list.length ? [] : ((d.backends || []).map(b => b.name + '：' + (b.reason || '未就绪')).slice(0, 4)),
      backends: list.map(b => b.name || String(b)),
    };
  } catch (e) { containers = { ok: false, reasons: [e.message], backends: [] }; }

  const checks = [];
  const add = (name, ok, detail) => checks.push({ name, ok, detail });

  add('运行内存', hw.memGB >= 8, '共 ' + hw.memGB + 'G，空闲 ' + hw.freeGB + 'G');
  add('工作区可写', (() => { try { fs.accessSync(ws, fs.constants.W_OK); return true; } catch (_) { return false; } })(), ws);
  add('推理引擎', !!rt.llama || !!rt.packs.some(p => p.llama), rt.llama || (rt.packs.find(p => p.llama) || {}).name || '没找到');
  add('语音运行时', !!rt.audio, rt.audio || '没找到');
  add('已装模型', found.length > 0, found.length + ' 个');
  add('模型推荐', !!(advice && advice.roles && advice.roles.length), advice ? (advice.profileLabel || advice.profile) : '无法评估');
  add('容器执行', containers.ok, containers.ok ? containers.backends.join(' / ') : '没有可用后端');
  add('语音模型目录', speech.asr.count > 0 || speech.tts.count > 0, '转写 ' + speech.asr.count + ' 个 / 合成 ' + speech.tts.count + ' 个');

  const disk = diskFreeGB(ws);
  add('磁盘余量', disk == null ? true : disk >= 5, disk == null ? '无法读取' : disk + 'G');

  const passed = checks.filter(c => c.ok).length;
  return {
    at: new Date().toISOString(),
    host: os.hostname(),
    platform: hw.platform + ' ' + hw.arch + ' / ' + os.release(),
    cpu: hw.cpu,
    cores: hw.cores,
    memGB: hw.memGB,
    freeGB: hw.freeGB,
    gpu: gpu ? (gpu.name || gpu.backend || '') + (gpu.vramGB ? ' ' + gpu.vramGB + 'G' : '') : '未识别',
    workspace: ws,
    diskFreeGB: disk,
    runtime: rt,
    speech,
    packs: packs.map(p => ({ id: p.id, name: p.name || p.id, installed: p.installed })),
    activePack,
    modelsFound: found.map(m => ({ name: m.name, sizeGB: m.sizeGB, path: m.path })),
    advice: advice ? { profile: advice.profile, label: advice.profileLabel, roles: (advice.roles || []).map(r => ({ role: r.roleName || r.role, pick: r.pick || r.label || '', have: r.have })) } : null,
    containers,
    checks,
    passed,
    total: checks.length,
  };
}

function renderMarkdown(r) {
  const L = [];
  L.push('# 本机验收报告');
  L.push('');
  L.push('- 时间：' + new Date(r.at).toLocaleString('zh-CN'));
  L.push('- 机器：' + r.host);
  L.push('- 系统：' + r.platform);
  L.push('- 处理器：' + r.cpu + '（' + r.cores + ' 核）');
  L.push('- 内存：' + r.memGB + ' GB（空闲 ' + r.freeGB + ' GB）');
  L.push('- 显卡：' + r.gpu);
  L.push('- 工作区：' + r.workspace + '（磁盘剩余 ' + (r.diskFreeGB == null ? '未知' : r.diskFreeGB + ' GB') + '）');
  L.push('');
  L.push('## 逐项检查（' + r.passed + '/' + r.total + ' 通过）');
  L.push('');
  L.push('| 项目 | 结果 | 详情 |');
  L.push('| --- | --- | --- |');
  for (const c of r.checks) L.push('| ' + c.name + ' | ' + (c.ok ? '通过' : '不通过') + ' | ' + String(c.detail || '').replace(/\|/g, '/') + ' |');
  L.push('');
  L.push('## 运行时');
  L.push('');
  L.push('- 主推理：' + (r.runtime.llama || '未找到'));
  L.push('- 语音：' + (r.runtime.audio || '未找到'));
  L.push('- 视频/图片：' + (r.runtime.diffusion || '未找到'));
  L.push('- 当前引擎包：' + (r.activePack || '内置'));
  if (r.runtime.packs.length) {
    L.push('- 已装引擎包：' + r.runtime.packs.map(p => p.name + (p.llama ? '（推理齐全）' : '（缺推理）')).join('、'));
  }
  L.push('');
  L.push('## 模型与建议');
  L.push('');
  L.push('- 已装模型：' + (r.modelsFound.length ? r.modelsFound.map(m => m.name + ' ' + (m.sizeGB || '?') + 'G').join('、') : '无'));
  if (r.advice) {
    L.push('- 硬件档位：' + (r.advice.label || r.advice.profile));
    for (const role of r.advice.roles) L.push('- ' + role.role + '：' + role.pick + (role.have ? '（已装）' : '（需下载）'));
  }
  L.push('');
  L.push('## 容器');
  L.push('');
  L.push(r.containers.ok ? '- 可用后端：' + r.containers.backends.join(' / ') : '- 没有可用后端：' + (r.containers.reasons.join('；') || '未知原因'));
  L.push('');
  L.push('## 结论');
  L.push('');
  const bad = r.checks.filter(c => !c.ok).map(c => c.name);
  L.push(bad.length ? '还差：' + bad.join('、') + '。' : '这台机器可以直接开工。');
  L.push('');
  return L.join('\n');
}

async function save(opts) {
  const o = opts || {};
  const r = await run(o);
  const md = renderMarkdown(r);
  const dir = String(o.outDir || o.workspace || process.cwd());
  let file = '';
  try {
    fs.mkdirSync(dir, { recursive: true });
    const name = '本机验收-' + new Date().toISOString().slice(0, 10) + '.md';
    file = path.join(dir, name);
    fs.writeFileSync(file, md, 'utf8');
  } catch (_) { file = ''; }
  return { ok: true, report: r, markdown: md, file };
}

module.exports = { run, save, renderMarkdown };
