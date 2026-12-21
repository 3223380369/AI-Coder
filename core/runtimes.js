'use strict';

// 运行环境登记表：记录“已经补齐到本机的语言运行时”放在哪里、哪个目录要加进 PATH。
// 目的是让沙盒里缺 node/python 时能补一次、长期可用，而不是每次换机重来。
const fs = require('fs');
const path = require('path');
const { spawn } = require('child_process');
const resources = require('./resources');
const paths = require('./paths');

function platformTag() {
  return process.platform === 'win32' ? 'win' : 'linux';
}

function rootDir(settings) {
  const s = settings || {};
  // packs 子目录是 GPU 加速包的安装位，不能拿来放语言运行时。
  const usable = p => p && !/[\\/]packs[\\/]/i.test(p);
  const cand = s.runtimeDir ? paths.expand(s.runtimeDir) : '';
  if (usable(cand) && fs.existsSync(cand)) return cand;
  const dirs = resources.runtimeDirs(s).filter(d => usable(d.path));
  const hit = dirs.find(d => fs.existsSync(path.join(d.path, 'llama')) || fs.existsSync(path.join(d.path, 'node')));
  if (hit) return hit.path;
  if (dirs.length) return dirs[0].path;
  return path.join(paths.appRoot(), 'runtime');
}

function regFile(settings) {
  return path.join(rootDir(settings), 'runtimes.json');
}

function load(settings) {
  try {
    const o = JSON.parse(fs.readFileSync(regFile(settings), 'utf8'));
    return o && typeof o === 'object' ? o : {};
  } catch (_) { return {}; }
}

function save(map, settings) {
  const file = regFile(settings);
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, JSON.stringify(map, null, 2), 'utf8');
  return file;
}

// bin 是相对安装目录的路径，'' 表示可执行文件就在安装目录根下（Windows 便携版常见）。
// 同一门语言在不同平台各存一条（win:python / linux:python），互不覆盖。
function register(name, info, settings) {
  const map = load(settings);
  const dir = path.resolve(String(info && info.dir || ''));
  if (!fs.existsSync(dir)) throw new Error('安装目录不存在：' + dir);
  const plat = String((info && info.platform) || platformTag());
  const key = plat + ':' + String(name);
  // 同时存一份相对路径：整个 runtime 目录随程序搬到别的机器、别的盘时，
  // 绝对路径会失效，相对路径还能对上。
  let rel = '';
  try {
    const r = path.relative(rootDir(settings), dir);
    if (r && !r.startsWith('..') && !path.isAbsolute(r)) rel = r;
  } catch (_) {}
  map[key] = {
    name: String(name),
    dir,
    rel,
    bin: String((info && info.bin) || ''),
    exe: String((info && info.exe) || ''),
    platform: plat,
    version: String((info && info.version) || ''),
    at: Date.now(),
  };
  save(map, settings);
  return map[key];
}

function unregister(name, settings, platform) {
  const map = load(settings);
  for (const k of Object.keys(map)) {
    const it = map[k] || {};
    const hit = it.name === String(name) || k === String(name) || k === (it.platform ? it.platform + ':' + name : '');
    if (!hit) continue;
    if (platform && it.platform && it.platform !== platform) continue;
    delete map[k];
  }
  save(map, settings);
  return map;
}

// 只返回指定平台可用的目录：默认按当前系统，容器里传 'linux'，
// 免得把 Windows 的 python.exe 挂进 Linux 容器还当成能跑。
function binDirs(settings, platform) {
  const want = platform || platformTag();
  const map = load(settings);
  const root = rootDir(settings);
  const out = [];
  for (const k of Object.keys(map)) {
    const it = map[k];
    if (!it) continue;
    if (it.platform && it.platform !== want) continue;
    // 优先用相对路径（换盘、换机后仍然有效），对不上再退回绝对路径。
    let base = '';
    if (it.rel) {
      const cand = path.join(root, it.rel);
      if (fs.existsSync(cand)) base = cand;
    }
    if (!base && it.dir && fs.existsSync(it.dir)) base = it.dir;
    if (!base) continue;
    const dir = it.bin ? path.join(base, it.bin) : base;
    if (fs.existsSync(dir)) out.push({ name: it.name || String(k).split(':').pop(), path: dir, exe: it.exe, version: it.version, platform: it.platform || want });
  }
  return out;
}

// 探测某个命令能不能跑，返回真实版本号，不做任何“应该能用”的推断。
function probe(command, opts) {
  const o = opts || {};
  return new Promise(resolve => {
    const started = Date.now();
    let out = '';
    let child;
    try {
      child = spawn(command, { shell: true, windowsHide: true, cwd: o.cwd || process.cwd(), env: o.env || process.env });
    } catch (e) {
      return resolve({ ok: false, output: String(e && e.message || e), ms: 0 });
    }
    const timer = setTimeout(() => { try { child.kill('SIGKILL'); } catch (_) {} }, Math.max(3000, Number(o.timeoutSec) || 15000) * 1000);
    child.stdout.on('data', d => { out += String(d); });
    child.stderr.on('data', d => { out += String(d); });
    child.on('error', e => { clearTimeout(timer); resolve({ ok: false, output: String(e && e.message || e), ms: Date.now() - started }); });
    child.on('close', code => {
      clearTimeout(timer);
      resolve({ ok: code === 0, code, output: out.trim().slice(0, 800), ms: Date.now() - started });
    });
  });
}

module.exports = { platformTag, rootDir, regFile, load, save, register, unregister, binDirs, probe };
