'use strict';

const fs = require('fs');
const path = require('path');
const paths = require('./paths');
const toolchains = require('./toolchains');

let CURRENT = {};

function configure(settings) {
  CURRENT = settings || {};
}

function runtimeDirs(settings) {
  settings = settings || CURRENT;
  const out = [];
  const add = (raw, source) => {
    const p = paths.expand(raw);
    if (p && !out.some(x => x.path.toLowerCase() === p.toLowerCase())) out.push({ path: p, source });
  };
  if (settings.runtimeDir) add(settings.runtimeDir, '设置');
  add(process.env.AICODER_RUNTIME, 'AICODER_RUNTIME');
  if (process.resourcesPath) add(path.join(process.resourcesPath, 'runtime'), '安装包 resources');
  add(path.join(paths.appRoot(), 'runtime'), '随包 runtime');
  return out;
}

function findRuntimeDir(settings) {
  const dirs = runtimeDirs(settings);
  const withLlama = dirs.find(x => paths.exists(path.join(x.path, 'llama', 'llama-server.exe')));
  if (withLlama) return withLlama;
  return dirs.find(x => paths.isDir(x.path)) || null;
}

function findAsset(rel, settings) {
  const dirs = runtimeDirs(settings);
  for (const d of dirs) {
    const p = path.join(d.path, ...String(rel).split(/[\\/]+/));
    if (paths.exists(p)) return { path: p, root: d.path, source: d.source };
  }
  return null;
}

function nodeBinDir(settings) {
  const a = findAsset(path.join('node', 'node.exe'), settings);
  return a ? path.dirname(a.path) : '';
}

function llamaDir(settings) {
  const a = findAsset(path.join('llama', 'llama-server.exe'), settings);
  return a ? path.dirname(a.path) : '';
}

function llamaServer(settings) {
  const a = findAsset(path.join('llama', 'llama-server.exe'), settings);
  return a ? a.path : '';
}

function noThinkTemplate(settings) {
  const a = findAsset(path.join('prompts', 'qwen-no-think.jinja'), settings);
  return a ? a.path : '';
}

function ffmpegPath(settings) {
  const a = findAsset(path.join('ffmpeg', 'ffmpeg.exe'), settings);
  if (a) return a.path;
  const env = paths.expand(process.env.FFMPEG_PATH);
  if (env && paths.exists(env)) return env;
  try {
    const p = require('@ffmpeg-installer/ffmpeg').path;
    if (p && paths.exists(p)) return p;
  } catch (_) {}
  for (const d of runtimeDirs(settings)) {
    for (const rel of [
      path.join('node_modules', '@ffmpeg-installer', 'win32-x64', 'ffmpeg.exe'),
      path.join('node_modules', '@ffmpeg-installer', 'ffmpeg', 'ffmpeg.exe'),
    ]) {
      const p = path.join(d.path, rel);
      if (paths.exists(p)) return p;
    }
  }
  return '';
}

const ASR_FOLDER = 'sherpa-onnx-paraformer-zh-small-2024-03-09';

function asrDir(settings) {
  const a = findAsset(path.join('asr', ASR_FOLDER, 'model.int8.onnx'), settings);
  return a ? path.dirname(a.path) : '';
}

function asrFiles(settings) {
  const dir = asrDir(settings);
  return { dir, model: dir ? path.join(dir, 'model.int8.onnx') : '', tokens: dir ? path.join(dir, 'tokens.txt') : '' };
}

function sizeText(n) {
  if (!n) return '0 B';
  if (n >= 1024 ** 3) return (n / 1024 ** 3).toFixed(2) + ' GB';
  if (n >= 1024 ** 2) return (n / 1024 ** 2).toFixed(1) + ' MB';
  return Math.round(n / 1024) + ' KB';
}

function assetRow(name, p, required) {
  const i = paths.info(p || '');
  const ok = !!p && i.exists;
  return { name, path: p || '', ok, required: !!required, size: i.size, sizeText: sizeText(i.size) };
}

// 不同 llama.cpp 构建里核心动态库命名不一样：CPU 内置包是 libllama.dll，
// 官方 Vulkan/CUDA 发行包是 llama.dll（外加 llama-server-impl.dll）。
// 以前只认 libllama.dll，导致换成官方包后这里永远报"缺失"，属于写死的断言。
const LLAMA_DEP_NAMES = ['llama.dll', 'libllama.dll', 'llama-server-impl.dll'];

function llamaDep(settings) {
  for (const name of LLAMA_DEP_NAMES) {
    const a = findAsset(path.join('llama', name), settings);
    if (a) return a.path;
  }
  return '';
}

function manifest(settings) {
  settings = settings || CURRENT;
  const root = findRuntimeDir(settings);
  const f = ffmpegPath(settings);
  const a = asrFiles(settings);
  const list = [
    assetRow('llama-server', llamaServer(settings), true),
    assetRow('llama 依赖', llamaDep(settings), true),
    assetRow('ffmpeg', f, true),
    assetRow('ASR 模型', a.model, true),
    assetRow('ASR 词表', a.tokens, true),
    assetRow('Qwen 模板', noThinkTemplate(settings), false),
  ];
  return { root, dirs: runtimeDirs(settings), assets: list, ok: list.filter(x => x.required).every(x => x.ok) };
}

function report(settings, opts) {
  settings = settings || CURRENT;
  opts = opts || {};
  const m = manifest(settings);
  const w = paths.resolveWorkspace(settings, opts.dataDir);
  const models = paths.modelDirInfo(settings, opts.dataDir);
  let tc = null;
  try { tc = toolchains.resolve(settings, opts.projectDir || settings.apkProjectDir || w.effective); } catch (_) {}
  const lines = ['路径与资源校验'];
  lines.push((w.effective && paths.isDir(w.effective) ? '  ✓ ' : '  ✗ ') + '工作区      ' + w.effective + '  (' + w.source + ')');
  if (w.fallbackUsed) lines.push('    ! 设置中的工作区不可用：' + (w.configured || '(空)') + '，已回退到 ' + w.effective);
  if (opts.dataDir) lines.push((paths.isDir(opts.dataDir) ? '  ✓ ' : '  ✗ ') + '数据目录    ' + opts.dataDir);
  lines.push((m.root ? '  ✓ ' : '  ✗ ') + '运行时根    ' + (m.root ? m.root.path + '  (' + m.root.source + ')' : '未找到 runtime'));
  for (const d of m.dirs) lines.push('    · ' + d.path + '  (' + d.source + ')' + (paths.isDir(d.path) ? '' : ' [不存在，仅候选]'));
  lines.push('', '随包资源：');
  for (const a of m.assets) {
    lines.push((a.ok ? '  ✓ ' : '  ✗ ') + a.name.padEnd(12, ' ') + ' ' + (a.ok ? a.path + '  ' + a.sizeText : '缺失' + (a.required ? '（必需）' : '（可选）')));
  }
  lines.push('', '模型目录：' + (models.existing.length ? models.existing.join('、') : '未检测到已存在的模型目录'));
  if (models.missing.length) lines.push('  未找到：' + models.missing.join('、'));
  if (tc) {
    lines.push('', 'Android 构建链：JDK ' + (tc.jdk ? tc.jdk.home : '未找到') + ' · SDK ' + (tc.sdk ? tc.sdk.home : '未找到') + ' · Gradle ' + (tc.wrapper || '未找到'));
  }
  lines.push('', m.ok ? '结论：随包资源完整，可迁移到新电脑后按上述候选顺序重新定位。' : '结论：有关键资源缺失，请设置 runtimeDir 或补齐随包 runtime。');
  return { ok: m.ok, output: lines.join('\n'), data: { workspace: w, runtime: m, models, toolchain: tc } };
}

module.exports = {
  configure, runtimeDirs, findRuntimeDir, findAsset, nodeBinDir, llamaDir, llamaServer, noThinkTemplate,
  ffmpegPath, asrDir, asrFiles, manifest, report, ASR_FOLDER,
};
