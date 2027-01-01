'use strict';

// 环境自检：把「每个功能到底靠什么跑起来」列成一张单子，首次使用逐项查一遍，
// 缺的就补、补不了的说清楚让用户装哪儿。
// 只做真实检测：文件在不在、能不能跑，绝不凭印象说“应该能用”。
const fs = require('fs');
const path = require('path');
const { spawn } = require('child_process');
const paths = require('./paths');
const resources = require('./resources');

function appRuntime() {
  return path.join(__dirname, '..', 'runtime');
}

// 运行时可能在随程序目录里，也可能被设置指到别的盘（引擎包），两处都看。
function runtimeRoots(settings) {
  const out = [];
  const add = (p) => {
    if (!p) return;
    const abs = path.resolve(String(p));
    if (!out.some(x => x.toLowerCase() === abs.toLowerCase())) out.push(abs);
  };
  const s = settings || {};
  if (s.runtimeDir) {
    try { add(paths.expand ? paths.expand(s.runtimeDir) : s.runtimeDir); } catch (_) { add(s.runtimeDir); }
  }
  try {
    for (const d of resources.runtimeDirs(s) || []) add(d && d.path);
  } catch (_) {}
  add(appRuntime());
  return out.filter(p => { try { return fs.existsSync(p); } catch (_) { return false; } });
}

function findInRoots(roots, rel) {
  for (const r of roots) {
    const p = path.join(r, rel);
    try { if (fs.existsSync(p)) return p; } catch (_) {}
  }
  return '';
}

function dirHasFiles(p) {
  try {
    const ents = fs.readdirSync(p, { withFileTypes: true });
    return ents.some(e => e.isFile() && !/\.(log|txt|md)$/i.test(e.name)) || ents.some(e => e.isDirectory());
  } catch (_) { return false; }
}

// Windows 上有些命令（如 wsl.exe）输出 UTF-16LE，直接按 utf8 拼字符串会变成
// 「\0 \0N\0A\0M\0E」这种乱码展示给用户。这里先攒字节，再按特征判编码。
function decodeOut(buf) {
  const b = Buffer.isBuffer(buf) ? buf : Buffer.from(String(buf || ''));
  if (!b.length) return '';
  let zeros = 0;
  const pairs = Math.floor(b.length / 2);
  for (let i = 1; i < b.length; i += 2) if (b[i] === 0) zeros++;
  if (pairs > 0 && zeros / pairs > 0.5) return b.toString('utf16le');
  return b.toString('utf8');
}

function runQuick(cmd, args, timeoutMs) {
  return new Promise((resolve) => {
    const chunks = [];
    let child;
    try {
      child = spawn(cmd, args || [], { windowsHide: true, shell: false });
    } catch (e) { return resolve({ ok: false, output: String(e && e.message || e) }); }
    const timer = setTimeout(() => { try { child.kill('SIGKILL'); } catch (_) {} }, timeoutMs || 8000);
    child.stdout.on('data', d => { chunks.push(Buffer.isBuffer(d) ? d : Buffer.from(String(d))); });
    child.stderr.on('data', d => { chunks.push(Buffer.isBuffer(d) ? d : Buffer.from(String(d))); });
    child.on('error', e => { clearTimeout(timer); resolve({ ok: false, output: String(e && e.message || e) }); });
    child.on('close', code => { clearTimeout(timer); resolve({ ok: code === 0, code, output: decodeOut(Buffer.concat(chunks)).replace(/\0/g, '').trim().slice(0, 400) }); });
  });
}

// 清单：id、中文名、这件东西撑起哪些功能、缺了会怎样、怎么判断、缺了怎么补
const ITEMS = [
  {
    id: 'llama', name: '本地推理引擎', feature: '本地大模型问答、代码、研究',
    rel: ['llama/llama-server.exe'], kind: 'file',
    how: '随程序自带。缺了多半是被杀毒软件删了或解压不完整',
    fix: 'reinstall',
  },
  {
    id: 'python', name: '内置 Python 运行环境', feature: '跑脚本、数据处理、工具链',
    rel: ['win-python/python.exe', 'win-python/python3.exe'], kind: 'file',
    how: '随程序自带，也可以用「补运行环境」联网重新下',
    fix: 'download',
    downloadName: 'python',
  },
  {
    id: 'node', name: '内置 Node 运行环境', feature: '跑前端工具链、项目脚本、本地服务',
    rel: ['node/node.exe', 'node/node'], kind: 'file',
    how: '随程序自带，也可以用「补运行环境」联网重新下',
    fix: 'download',
    downloadName: 'node',
  },
  {
    id: 'ffmpeg', name: '音视频处理内核', feature: '转码、抽帧、配音合成、视频拼接',
    rel: ['ffmpeg/ffmpeg.exe'], kind: 'file',
    how: '随程序自带', fix: 'reinstall',
  },
  {
    id: 'audio', name: '语音识别与合成运行时', feature: '本地转写、语音合成、声音克隆',
    rel: ['audio/audiocpp_cli.exe', 'audio/audiocpp_server.exe'], kind: 'file',
    how: '随程序自带', fix: 'reinstall',
  },
  {
    id: 'sd', name: '图片视频生成运行时', feature: '本地出图、图生图、文生视频',
    rel: ['sd/sd-cli.exe', 'sd/sd-server.exe'], kind: 'file',
    how: '随程序自带', fix: 'reinstall',
  },
  {
    id: 'unix', name: '常用命令工具链', feature: '复制、移动、删除、查找、压缩解包等命令',
    rel: ['busybox/cp.exe'], kind: 'file',
    how: '随程序自带，缺了会让模型写的复制、查找类命令全部报错',
    fix: 'reinstall',
  },
  {
    id: 'tools', name: '常用开发工具', feature: '版本控制、代码搜索、按名找文件、数据格式处理、压缩、文档转换',
    rel: ['tools/rg/rg.exe', 'tools/git/cmd/git.exe', 'tools/jq/jq.exe'], kind: 'file',
    how: '随程序自带，缺了这些模型就只能靠原始命令硬凑，容易出错',
    fix: 'reinstall',
  },
  {
    id: 'asr', name: '中文语音识别模型', feature: '把录音和语音转成文字',
    rel: ['asr', 'sherpa-onnx-paraformer-zh-small-2024-03-09'], kind: 'dir',
    how: '随程序自带', fix: 'reinstall',
  },
  {
    id: 'gh', name: '代码托管命令行', feature: '查仓库、看议题与合并请求、调接口',
    rel: ['tools/gh/gh.exe', 'tools/gh/bin/gh.exe'], kind: 'file',
    extra: '按需组件：用到再补，不补也能用其他方式访问仓库',
    how: '点「补齐」会联网下载，约 48MB', fix: 'download-tool',
    url: 'https://github.com/cli/cli/releases/download/v2.63.2/gh_2.63.2_windows_amd64.zip', pick: 'gh.exe',
  },
  {
    id: 'astgrep', name: '结构化代码搜索', feature: '按语法结构找代码、安全地批量改写',
    rel: ['tools/astgrep/sg.exe'], kind: 'file',
    extra: '按需组件：用到再补',
    how: '点「补齐」会联网下载，约 43MB', fix: 'download-tool',
    url: 'https://github.com/ast-grep/ast-grep/releases/download/0.38.5/app-x86_64-pc-windows-msvc.zip', pick: 'sg.exe',
  },
  {
    id: 'pandoc', name: '文档格式转换', feature: 'Markdown、Word、HTML 互转',
    rel: ['tools/pandoc/pandoc.exe'], kind: 'file',
    extra: '按需组件：用到再补，体积较大',
    how: '点「补齐」会联网下载，约 212MB', fix: 'download-tool',
    url: 'https://github.com/jgm/pandoc/releases/download/3.6.3/pandoc-3.6.3-windows-x86_64.zip', pick: 'pandoc.exe',
  },
  {
    id: 'duckdb', name: '数据文件直查', feature: '直接查表格文件做统计，不用写脚本',
    rel: ['tools/duckdb/duckdb.exe'], kind: 'file',
    extra: '按需组件：用到再补',
    how: '点「补齐」会联网下载，约 28MB', fix: 'download-tool',
    url: 'https://github.com/duckdb/duckdb/releases/download/v1.1.3/duckdb_cli-windows-amd64.zip', pick: 'duckdb.exe',
  },
  {
    id: 'ytdlp', name: '网络视频下载', feature: '按平台规则下载视频做后续处理',
    rel: ['tools/ytdlp/yt-dlp.exe'], kind: 'file',
    extra: '按需组件：用到再补',
    how: '点「补齐」会联网下载，约 23MB', fix: 'download-tool',
    url: 'https://github.com/yt-dlp/yt-dlp/releases/latest/download/yt-dlp.exe', pick: 'yt-dlp.exe',
  },
  {
    id: 'container', name: '容器运行时', feature: '隔离执行、Linux 容器里跑项目',
    extra: '可选：不装也能用，只是少了隔离执行和 Linux 环境',
    kind: 'system',
    probes: [['docker', ['info']], ['wsl', ['-l', '-v']]],
    how: '需要你手动装 Docker Desktop 或启用 WSL2，装完重启一次',
    fix: 'manual',
    links: ['https://www.docker.com/products/docker-desktop/', 'https://learn.microsoft.com/windows/wsl/install'],
  },
  {
    id: 'gpu', name: '显卡驱动与加速', feature: '推理和出图提速',
    extra: '可选：没有独显也能纯 CPU 跑，只是慢',
    kind: 'system',
    probes: [['nvidia-smi', ['--query-gpu=name,driver_version', '--format=csv,noheader']]],
    how: '装显卡厂商官方驱动即可，不需要额外运行库',
    fix: 'manual',
    links: ['https://www.nvidia.cn/Download/index.aspx'],
  },
];

async function checkItem(it, roots) {
  const base = { id: it.id, name: it.name, feature: it.feature, extra: it.extra || '', how: it.how, fix: it.fix, links: it.links || [] };
  if (it.kind === 'system') {
    for (const [cmd, args] of it.probes || []) {
      const r = await runQuick(cmd, args, 8000);
      if (r.ok) {
        // wsl -l -v 的第一行是表头「NAME STATE VERSION」，拿它当结果等于没显示任何信息。
        const lines = String(r.output || '').split(/\r?\n/).map(s => s.replace(/\0/g, '').trim())
          .filter(s => s && !/^NAME\s+STATE/i.test(s));
        return Object.assign(base, { ok: true, detail: (lines[0] || '可用').slice(0, 120) });
      }
    }
    return Object.assign(base, { ok: false, detail: '没检测到' });
  }
  for (const rel of it.rel || []) {
    const p = findInRoots(roots, rel);
    if (!p) continue;
    if (it.kind === 'dir') {
      if (dirHasFiles(p)) return Object.assign(base, { ok: true, detail: p });
      continue;
    }
    try {
      const st = fs.statSync(p);
      if (st.isFile() && st.size > 1024) {
        return Object.assign(base, { ok: true, detail: p, sizeMB: Math.round(st.size / 1024 / 1024 * 10) / 10 });
      }
    } catch (_) {}
  }
  return Object.assign(base, { ok: false, detail: '没找到文件' });
}

// 全量自检。fast=true 时只查文件在不在，不跑外部命令，用于刚启动那一下。
async function check(settings, opts) {
  const fast = !!(opts && opts.fast);
  const roots = runtimeRoots(settings);
  const list = [];
  for (const it of ITEMS) {
    if (fast && it.kind === 'system') {
      list.push({ id: it.id, name: it.name, feature: it.feature, extra: it.extra || '', how: it.how, fix: it.fix, links: it.links || [], ok: null, detail: '需要点「立即自检」才会真去探' });
      continue;
    }
    list.push(await checkItem(it, roots));
  }
  const mustMiss = list.filter(x => !x.ok && x.ok !== null && x.fix !== 'manual' && !x.extra);
  return {
    ok: mustMiss.length === 0,
    at: Date.now(),
    roots,
    items: list,
    missing: list.filter(x => x.ok === false).map(x => x.name),
    blocking: mustMiss.map(x => x.name),
  };
}

// 给模型的“本机有什么命令”说明。只在真有这个文件时才写进去，
// 否则模型会照着提示去用一个不存在的命令，然后又绕回手写长命令。
function toolsPrompt(settings) {
  const roots = runtimeRoots(settings || {});
  const has = (rel) => !!findInRoots(roots, rel);
  const lines = [];
  if (has('busybox/cp.exe')) lines.push('复制、移动、删除、列目录、看文件、按内容搜、文本替换、压缩解包、看前几行：直接写 cp、mv、rm、ls、cat、grep、sed、tar、unzip、head、wc 这类命令就能跑，别用 Windows 的 copy、move、dir 硬拼');
  if (has('tools/git/cmd/git.exe')) lines.push('git：看改动、看历史、提交、拉取（版本控制）');
  if (has('tools/rg/rg.exe')) lines.push('rg：在整个项目里搜文字，自动跳过依赖目录和二进制文件，比 grep 快得多');
  if (has('tools/fd/fd.exe')) lines.push('fd：按文件名找文件，语法比 find 简单，也自动跳过依赖目录');
  if (has('tools/jq/jq.exe')) lines.push('jq：从一大段 JSON 里挑字段，别把整份 JSON 读进上下文');
  if (has('tools/yq/yq.exe')) lines.push('yq：处理 YAML 配置');
  if (has('tools/duckdb/duckdb.exe')) lines.push('duckdb：直接查 CSV、Parquet，做统计比写脚本快');
  if (has('tools/sqlite/sqlite3.exe')) lines.push('sqlite3：本地数据库查询与建表');
  if (has('tools/7zip/7zr.exe')) lines.push('7zr：解压 .7z 压缩包');
  if (has('tools/pandoc/pandoc.exe')) lines.push('pandoc：文档格式互转（Markdown、Word、HTML、PDF 源）');
  if (has('tools/uv/uv.exe')) lines.push('uv：装 Python 包、建虚拟环境，比 pip 快');
  if (has('tools/gh/gh.exe') || has('tools/gh/bin/gh.exe')) lines.push('gh：查仓库、看议题与合并请求、调接口');
  if (has('tools/ytdlp/yt-dlp.exe')) lines.push('yt-dlp：下载网络视频（按平台规则使用）');
  if (has('tools/astgrep/sg.exe')) lines.push('sg：按语法结构搜索和改写代码，比正则安全');
  if (!lines.length) return '';
  return '\n\n本机已经装好下面这些命令，直接写命令名就能跑，不要让用户自己装、也不用找完整路径：\n- '
    + lines.join('\n- ')
    + '\n能用它们就别手写又长又容易错的原始命令；处理大文件、大 JSON、大表格时先用这些命令取需要的部分，再把结果读进上下文。';
}

module.exports = { check, ITEMS, runtimeRoots, appRuntime, toolsPrompt };
