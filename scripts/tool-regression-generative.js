#!/usr/bin/env node
'use strict';

// 真实“生成/模型类”工具回归：在线图像、分镜视频、翻译、代码子智能体、音乐服务契约。
// 模型推理会临时启动一个独立 llama.cpp 服务，跑完即停；不依赖 Electron 窗口。
const fs = require('fs');
const path = require('path');
const os = require('os');
const http = require('http');
const Module = require('module');

const ROOT = path.resolve(__dirname, '..');
const WS = path.resolve(ROOT, '..', 'tmp', 'tool-regression-0200');
const APPDATA = path.resolve(ROOT, '..', 'tmp', 'tool-regression-appdata-0200');
const origLoad = Module._load;
Module._load = function (request, parent, isMain) {
  if (request === 'electron') return { app: { getPath: () => APPDATA } };
  return origLoad.call(this, request, parent, isMain);
};

const imageGenerate = require(path.join(ROOT, 'tools', 'image_generate.js'));
const videoGenerate = require(path.join(ROOT, 'tools', 'video_generate.js'));
const translateText = require(path.join(ROOT, 'tools', 'translate_text.js'));
const codeTask = require(path.join(ROOT, 'tools', 'code_task.js'));
const musicGenerate = require(path.join(ROOT, 'tools', 'music_generate.js'));

let settings = {};
try { settings = JSON.parse(fs.readFileSync(path.join(process.env.APPDATA || '', 'AICoder', 'settings.json'), 'utf8')); } catch (_) {}
settings = Object.assign({}, settings, { allowCodeExec: true, codeTimeoutSec: 120, imageTimeoutSec: 120, musicGenTimeoutSec: 30 });
const ctx = { workspace: WS, settings, base: '', complete: null, signal: null };

const results = [];
function record(name, ok, detail, skip) {
  results.push({ name, ok: !!ok, skip: !!skip, detail: String(detail || '') });
  console.log((skip ? 'SKIP ' : ok ? 'PASS ' : 'FAIL ') + name + ' | ' + String(detail || '').replace(/\n/g, ' / ').slice(0, 220));
}
function mustInclude(t, re) { return re.test(t) ? '' : '缺少预期内容：' + re; }

async function run(tool, name, args, check, opts) {
  let r;
  try { r = await tool.run(args || {}, ctx); } catch (e) { r = { ok: false, output: '抛出异常：' + e.message }; }
  const text = String((r && (r.output || r.text)) || '');
  let why = '';
  try { why = check ? (check(text, r) || '') : ''; } catch (e) { why = '校验异常：' + e.message; }
  const skipReason = opts && opts.skipIf ? opts.skipIf(text, r) : '';
  if (skipReason) { record(name, true, skipReason, true); return { ok: false, r, text, skipped: true }; }
  record(name, !!(r && r.ok !== false) && !why, why || text.slice(0, 180));
  return { ok: !!(r && r.ok !== false), r, text };
}

function makePng(file) {
  const p = path.join(ROOT, '..', 'tmp', 'verify-all-0147', 'ws', path.basename(file));
  if (!fs.existsSync(p)) throw new Error('缺少 PNG 夹具：' + p);
  fs.copyFileSync(p, file);
}

function wavSilence(seconds) {
  const rate = 8000, ch = 1, bits = 16;
  const dataLen = rate * seconds * ch * bits / 8;
  const b = Buffer.alloc(44 + dataLen);
  b.write('RIFF', 0); b.writeUInt32LE(36 + dataLen, 4); b.write('WAVE', 8);
  b.write('fmt ', 12); b.writeUInt32LE(16, 16); b.writeUInt16LE(1, 20); b.writeUInt16LE(ch, 22);
  b.writeUInt32LE(rate, 24); b.writeUInt32LE(rate * ch * bits / 8, 28); b.writeUInt16LE(ch * bits / 8, 32); b.writeUInt16LE(bits, 34);
  b.write('data', 36); b.writeUInt32LE(dataLen, 40);
  return b;
}

(async () => {
  fs.rmSync(WS, { recursive: true, force: true });
  for (const d of ['img', 'out', 'code']) fs.mkdirSync(path.join(WS, d), { recursive: true });
  makePng(path.join(WS, 'img', 'a.png'));
  makePng(path.join(WS, 'img', 'b.png'));

  // 1) 在线文生图
  const img = await run(imageGenerate, 'image_generate:online', { prompt: 'minimal flat blue square icon, plain background', out: 'out/gen.png', width: 320, height: 320, count: 1 }, t => {
    if (/降级|本地示意图|不可用/.test(t)) return '在线服务不可用，只返回了降级图';
    return mustInclude(t, /已生成/);
  }, {});
  if (img.ok) {
    const f = path.join(WS, 'out', 'gen.png');
    const f2 = path.join(WS, 'out', 'gen.jpg');
    const actual = fs.existsSync(f) ? f : (fs.existsSync(f2) ? f2 : '');
    if (!actual || fs.statSync(actual).size < 1000) record('image_generate:file', false, '图像产物缺失或过小');
    else record('image_generate:file', true, path.basename(actual) + ' ' + fs.statSync(actual).size + ' bytes');
  }

  // 2) 分镜视频（用已有图，不再打在线图像通道）
  const vid = await run(videoGenerate, 'video_generate:images', { prompt: '两帧回归短片', images: ['img/a.png', 'img/b.png'], out: 'out/vid.mp4', duration: 2, width: 320, height: 240, fps: 24, narration: false }, t => mustInclude(t, /已生成|合成/));
  if (vid.ok) {
    const f = path.join(WS, 'out', 'vid.mp4');
    if (!fs.existsSync(f) || fs.statSync(f).size < 1000) record('video_generate:file', false, '视频产物缺失或过小');
    else record('video_generate:file', true, fs.statSync(f).size + ' bytes');
  }

  // 3) 音乐服务契约：本地 mock 返回 WAV，验证 POST 参数、落盘和大小
  const musicServer = http.createServer((req, res) => {
    if (req.method !== 'POST' || req.url !== '/music') { res.writeHead(404); res.end('no'); return; }
    let body = '';
    req.on('data', c => { body += c; });
    req.on('end', () => {
      let j = {}; try { j = JSON.parse(body); } catch (_) {}
      if (!j.prompt) { res.writeHead(400); res.end('missing prompt'); return; }
      const wav = wavSilence(1);
      res.writeHead(200, { 'Content-Type': 'audio/wav', 'Content-Length': String(wav.length) });
      res.end(wav);
    });
  });
  await new Promise(r => musicServer.listen(0, '127.0.0.1', r));
  settings.musicGenUrl = 'http://127.0.0.1:' + musicServer.address().port + '/music';
  try {
    await run(musicGenerate, 'music_generate:service-contract', { prompt: 'calm piano 8 seconds', path: 'out/music.wav', duration: 2 }, t => mustInclude(t, /已生成|已保存/));
    const f = path.join(WS, 'out', 'music.wav');
    if (!fs.existsSync(f) || fs.statSync(f).size < 1000) record('music_generate:file', false, '音乐产物缺失');
    else record('music_generate:file', true, fs.statSync(f).size + ' bytes');
  } finally { musicServer.close(); }

  // 4) 模型类：临时启动 llama.cpp 服务
  const { LlamaService } = require(path.join(ROOT, 'core', 'models.js'));
  const agent = require(path.join(ROOT, 'core', 'agent.js'));
  const model = String(settings.chatModel || '').trim();
  if (!model || !fs.existsSync(model)) {
    record('model:chat', true, '未配置 chatModel，模型类工具跳过', true);
    record('translate_text:main', true, '模型不可用，跳过', true);
    record('code_task:real-model', true, '模型不可用，跳过', true);
  } else {
    const svc = new LlamaService('main');
    let started = false;
    try {
      const port = await new Promise((resolve, reject) => {
        const s = require('net').createServer();
        s.on('error', reject);
        s.listen(0, '127.0.0.1', () => { const p = s.address().port; s.close(() => resolve(p)); });
      });
      const st = await svc.start({
        model, ctx: Number(settings.ctx) || 16384, gpuLayers: Number(settings.gpuLayers), threads: Number(settings.threads) || 0,
        batch: Number(settings.batch) || 0, port, kind: 'main', deepThinking: false, loadTimeoutSec: 300,
      });
      started = true;
      ctx.base = st.base || svc.base;
      ctx.complete = agent.complete;
      record('model:chat-start', true, ctx.base + ' / ' + path.basename(model));

      const tr = await run(translateText, 'translate_text:main', { text: 'The build passed. Keep the API unchanged.', target: '简体中文', engine: 'main' }, t => (/构建|编译|通过/.test(t) && /API/.test(t)) ? '' : '译文没有覆盖原文关键信息');
      if (tr.ok) {
        // 写文件入口也跑一次
        await run(translateText, 'translate_text:out-file', { text: 'Hello, AI Coder.', target: '简体中文', engine: 'main', out: 'out/translated.txt' }, t => mustInclude(t, /已写入/));
        if (!fs.existsSync(path.join(WS, 'out', 'translated.txt'))) record('translate_text:file', false, '译文文件缺失');
      }

      const code = await run(codeTask, 'code_task:real-model', {
        task: '在工作区创建 code/hello.py：函数 greet(name) 返回 "Hello, " + name；只改这一个文件。',
        apply: false, review: false, verify: false,
      }, t => (/planner 目标/.test(t) && /coder 产出：/.test(t)) ? '' : '缺少 planner 目标或 coder 产出');
    } catch (e) {
      record('model:chat-start', false, '模型启动失败：' + e.message);
      record('translate_text:main', false, '未执行：模型未启动');
      record('code_task:real-model', false, '未执行：模型未启动');
    } finally {
      if (started) { try { await svc.stop(); } catch (_) {} }
    }
  }

  const failed = results.filter(x => !x.ok && !x.skip);
  const evidence = {
    at: new Date().toISOString(),
    version: require(path.join(ROOT, 'package.json')).version,
    workspace: WS,
    total: results.length,
    passed: results.filter(x => x.ok && !x.skip).length,
    skipped: results.filter(x => x.skip).length,
    failed: failed.length,
    results,
  };
  fs.writeFileSync(path.join(WS, 'evidence.json'), JSON.stringify(evidence, null, 2), 'utf8');
  console.log('\n总计 ' + results.length + '，通过 ' + evidence.passed + '，跳过 ' + evidence.skipped + '，失败 ' + failed.length + '；证据 ' + path.join(WS, 'evidence.json'));
  process.exit(failed.length ? 1 : 0);
})().catch(e => { console.error('HARNESS_FAIL', e); process.exit(2); });
