'use strict';

// 可选本地 MusicGen 服务：仅在用户配置了 Python 与本地模型目录时启动。
// audio.cpp 是首选；本服务用于没有 audio.cpp 运行时、但机器有 Python 的环境。
const fs = require('fs');
const path = require('path');
const http = require('http');
const { spawn, spawnSync } = require('child_process');
const { httpJson, freePort } = require('./models');

let current = { child: null, port: 0 };

function appRoot() { return path.resolve(__dirname, '..'); }
function scriptPath() { return path.join(appRoot(), 'scripts', 'music-service.py'); }

function configured(settings) {
  const s = settings || {};
  return Boolean(String(s.musicPython || '').trim()) || Boolean(String(s.musicGenModelDir || '').trim());
}

function modelDir(settings) {
  const v = String((settings || {}).musicGenModelDir || '').trim();
  return v ? path.resolve(v) : '';
}

function status(settings) {
  let py = String((settings || {}).musicPython || '').trim();
  const dir = modelDir(settings);
  let pythonOk = false;
  const check = exe => {
    try {
      const r = spawnSync(exe, ['--version'], { timeout: 4000, windowsHide: true, encoding: 'utf8' });
      return !r.error && r.status === 0 && /python/i.test(String(r.stdout || '') + String(r.stderr || ''));
    } catch (_) { return false; }
  };
  if (py) {
    pythonOk = fs.existsSync(py) && check(py);
  } else {
    pythonOk = check('python');
    if (pythonOk) py = 'python';
  }
  const ready = Boolean(pythonOk && dir && fs.existsSync(dir) && fs.existsSync(scriptPath()));
  let reason = '';
  if (!pythonOk) reason = '未找到可用的 Python 解释器';
  else if (!dir || !fs.existsSync(dir)) reason = '未配置本地 MusicGen 模型目录';
  return { ready, python: py, pythonOk, modelDir: dir, script: scriptPath(), reason };
}

function probe(port) {
  return httpJson('http://127.0.0.1:' + port + '/health', 800).then(r => r && r.ok === true).catch(() => false);
}

async function ensureService(settings) {
  const st = status(settings);
  if (!st.ready) throw new Error(st.reason || '本地 MusicGen 未配置');
  if (settings.musicGenServicePort && await probe(Number(settings.musicGenServicePort))) {
    return { port: Number(settings.musicGenServicePort), child: null };
  }
  const port = Number(settings.musicGenServicePort) || await freePort(18120);
  const logFile = path.join(appRoot(), 'tmp', 'musicgen-service.log');
  fs.mkdirSync(path.dirname(logFile), { recursive: true });
  const out = fs.openSync(logFile, 'a');
  const child = spawn(st.python, [st.script], {
    cwd: appRoot(),
    windowsHide: true,
    env: Object.assign({}, process.env, {
      MUSICGEN_MODEL: st.modelDir,
      MUSICGEN_DEVICE: String(settings.musicGenDevice || 'auto'),
      MUSICGEN_PORT: String(port),
    }),
    stdio: ['ignore', out, out],
  });
  child.on('error', () => {});
  // 音乐生成服务（Python 起的那套）比普通模型加载慢，单独给它一个超时；
  // 没设就退回“音乐模型加载超时”，再没有才用 600 秒。
  const genTimeoutSec = Number(settings.musicGenLoadTimeoutSec) || Number(settings.musicLoadTimeoutSec) || 600;
  const deadline = Date.now() + genTimeoutSec * 1000;
  while (Date.now() < deadline) {
    if (await probe(port)) { current = { child, port }; return { port, child }; }
    await new Promise(r => setTimeout(r, 3000));
  }
  try { child.kill(); } catch (_) {}
  throw new Error('本地 MusicGen 服务启动超时，日志：' + logFile);
}

function generate(settings, args) {
  return new Promise((resolve, reject) => {
    const payload = JSON.stringify({
      prompt: String(args.prompt || ''),
      duration: Math.max(0.5, Number(args.duration) || Number(settings.musicLocalDurationSec) || 8),
      seed: Number(args.seed) || 42,
      steps: Number(args.steps) || 0,
      guidance: Number(args.guidance) || 0,
    });
    const timeoutMs = (Number(settings.musicLocalTimeoutSec) > 0)
      ? Number(settings.musicLocalTimeoutSec) * 1000
      : Math.max(600, (Number(args.duration) || 8) * 90) * 1000;
    const req = http.request({
      host: '127.0.0.1', port: current.port, path: '/generate', method: 'POST',
      headers: { 'Content-Type': 'application/json', 'Content-Length': Buffer.byteLength(payload) },
      timeout: timeoutMs,
    }, res => {
      const chunks = [];
      res.on('data', d => chunks.push(d));
      res.on('end', () => {
        if (res.statusCode !== 200) {
          reject(new Error('MusicGen 返回 ' + res.statusCode + '：' + Buffer.concat(chunks).toString('utf8').slice(0, 500)));
          return;
        }
        resolve({ data: Buffer.concat(chunks), headers: res.headers });
      });
    });
    req.on('timeout', () => req.destroy(new Error('本地 MusicGen 生成超时')));
    req.on('error', reject);
    req.write(payload);
    req.end();
  });
}

function stop() {
  if (current.child) {
    try { current.child.kill(); } catch (_) {}
  }
  current = { child: null, port: 0 };
}

module.exports = { configured, status, ensureService, generate, scriptPath, stop };
