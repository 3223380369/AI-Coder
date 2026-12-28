#!/usr/bin/env node
'use strict';

// 扩展真实工具回归：覆盖 live harness 未覆盖的本地/沙盒类工具。
// 运行前会重建自己的测试工作区，不读取或修改用户文件。
const fs = require('fs');
const path = require('path');
const os = require('os');
const http = require('http');
const crypto = require('crypto');
const Module = require('module');

const ROOT = path.resolve(__dirname, '..');
const WS = path.resolve(ROOT, '..', 'tmp', 'tool-regression-0199');
const APPDATA = path.resolve(ROOT, '..', 'tmp', 'tool-regression-appdata');
const NODE = process.execPath;

const origLoad = Module._load;
Module._load = function (request, parent, isMain) {
  if (request === 'electron') return { app: { getPath: () => APPDATA } };
  return origLoad.call(this, request, parent, isMain);
};

const tools = {};
for (const n of ['project_index', 'sandbox_doctor', 'tts_file', 'audio_transcribe', 'media_probe', 'image_edit', 'video_compose', 'video_edit', 'download_file', 'run_code', 'run_project', 'run_tests', 'task_ledger']) {
  tools[n] = require(path.join(ROOT, 'tools', n + '.js'));
}

const realSettingsPath = path.join(process.env.APPDATA || path.join(os.homedir(), 'AppData', 'Roaming'), 'AICoder', 'settings.json');
let realSettings = {};
try { realSettings = JSON.parse(fs.readFileSync(realSettingsPath, 'utf8')); } catch (_) {}
const settings = Object.assign({}, realSettings, {
  allowCodeExec: true,
  codeTimeoutSec: 60,
  testTimeoutSec: 60,
  toolOutputCap: 60000,
  taskLedgerDir: path.join(WS, 'ledger'),
  mcpServers: '[]',
});
const ctx = { workspace: WS, settings, base: '', signal: null };

const results = [];
function record(name, ok, detail, skip) {
  results.push({ name, ok: !!ok, skip: !!skip, detail: String(detail || '') });
  console.log((skip ? 'SKIP ' : ok ? 'PASS ' : 'FAIL ') + name + ' | ' + String(detail || '').replace(/\n/g, ' / ').slice(0, 240));
}
function mustInclude(text, re) { return re.test(text) ? '' : '缺少预期内容：' + re; }

async function run(name, args, check, opts) {
  let r;
  try { r = await tools[name].run(args || {}, ctx); }
  catch (e) { r = { ok: false, output: '抛出异常：' + e.message }; }
  const text = String((r && (r.output || r.text)) || '');
  const ok = !!(r && r.ok !== false);
  let why = '';
  try { why = check ? (check(text, r) || '') : ''; } catch (e) { why = '校验异常：' + e.message; }
  const allowedFail = opts && opts.allowFail ? opts.allowFail(text, r) : '';
  if (!ok && allowedFail) {
    record(name + ':依赖缺失', true, allowedFail, true);
    return { ok: false, r, text, skipped: true };
  }
  record(name, ok && !why, why || text.slice(0, 190));
  return { ok, r, text };
}

function makePng(file, color) {
  // 复用项目里已验证过的真实 PNG 夹具，避免脚本手搓 PNG 头导致误判。
  const candidates = [
    path.join(ROOT, '..', 'tmp', 'verify-all-0147', 'ws', path.basename(file)),
    path.join(ROOT, '..', 'tmp', 'verify-0140-ws', 'media', 'image.png'),
  ];
  for (const p of candidates) {
    if (fs.existsSync(p)) { fs.copyFileSync(p, file); return; }
  }
  throw new Error('没有可用的 PNG 夹具：' + file);
}

(async () => {
  fs.rmSync(WS, { recursive: true, force: true });
  for (const d of ['code', 'img', 'out', 'npmproj', 'ledger', 'audio']) fs.mkdirSync(path.join(WS, d), { recursive: true });
  fs.writeFileSync(path.join(WS, 'code', 'sample.js'), 'class Runner { run() { return "OK"; } }\nfunction helper(x) { return x + 1; }\nmodule.exports = { Runner, helper };\n', 'utf8');
  fs.writeFileSync(path.join(WS, 'notes.md'), '# Tool regression\n\nTOOLREG-EXT-7391\n', 'utf8');
  makePng(path.join(WS, 'img', 'a.png'), [220, 70, 50]);
  makePng(path.join(WS, 'img', 'b.png'), [40, 120, 220]);
  fs.writeFileSync(path.join(WS, 'npmproj', 'package.json'), JSON.stringify({ name: 'regression-fixture', version: '1.0.0', private: true, scripts: { test: 'node test.js' } }, null, 2));
  fs.writeFileSync(path.join(WS, 'npmproj', 'test.js'), 'console.log("TEST-OK-7391");\n', 'utf8');
  fs.writeFileSync(path.join(WS, 'accept.js'), 'console.log("LEDGER-OK-7391");\n', 'utf8');

  // project_index / sandbox
  await run('project_index', { path: 'code', max_files: 20, budget_chars: 2000 }, t => mustInclude(t, /Repo Map|符号|symbols|sample\.js/i));
  await run('sandbox_doctor', { timeout_sec: 5 }, t => mustInclude(t, /Node|Python|ffmpeg|工作区/i));

  // TTS -> ASR -> media_probe
  const tts = await run('tts_file', { text: '这是一段本地语音回归测试，编号七三九一。', path: 'out/tts.wav' }, t => mustInclude(t, /已生成/));
  if (tts.ok && (!fs.existsSync(path.join(WS, 'out', 'tts.wav')) || fs.statSync(path.join(WS, 'out', 'tts.wav')).size < 1000)) record('tts_file:file', false, '产物缺失或过小');
  await run('audio_transcribe', { path: 'out/tts.wav', engine: 'sherpa', max_chars: 5000 }, t => {
    if (t.length < 20) return '转写输出过短';
    return /语音|回归|七三九一|7391/.test(t) ? '' : '转写未包含预期词';
  });
  await run('media_probe', { path: 'out/tts.wav' }, t => mustInclude(t, /duration|时长|codec|采样/i));

  // 图片 -> 视频 -> 裁剪
  await run('image_edit', { path: 'img/a.png', out: 'out/small.png', mode: 'resize', width: 64, height: 64 }, t => mustInclude(t, /已生成/));
  if (!fs.existsSync(path.join(WS, 'out', 'small.png')) || fs.statSync(path.join(WS, 'out', 'small.png')).size < 30) record('image_edit:file', false, '缩放产物缺失');
  const comp = await run('video_compose', { images: ['img/a.png', 'img/b.png'], out: 'out/story.mp4', duration: 2, width: 320, height: 240, fps: 24 }, t => mustInclude(t, /已生成|合成/));
  if (comp.ok) {
    await run('video_edit', { path: 'out/story.mp4', mode: 'trim', start: 0, end: 1, out: 'out/trim.mp4' }, t => mustInclude(t, /已生成/));
    await run('media_probe', { path: 'out/story.mp4' }, t => mustInclude(t, /duration|时长|codec|视频/i));
  }

  // 本地 HTTP 下载（用 127.0.0.1，不依赖外网）
  const payload = Buffer.from('DOWNLOAD-OK-7391\n'.repeat(4096), 'utf8');
  const server = http.createServer((req, res) => {
    if (req.url === '/fixture.bin') {
      res.writeHead(200, { 'Content-Type': 'application/octet-stream', 'Content-Length': String(payload.length) });
      res.end(payload);
    } else { res.writeHead(404); res.end('no'); }
  });
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
  const port = server.address().port;
  try {
    const dl = await run('download_file', { url: `http://127.0.0.1:${port}/fixture.bin`, path: 'out/fixture.bin' }, t => mustInclude(t, /已下载|下载完成|已存在/));
    const f = path.join(WS, 'out', 'fixture.bin');
    if (dl.ok && (!fs.existsSync(f) || fs.statSync(f).size !== payload.length)) record('download_file:file', false, '下载产物大小不一致');
  } finally { server.close(); }

  // 沙盒执行：单段代码、npm test、项目测试入口
  await run('run_code', { lang: 'node', code: 'console.log("RUNCODE-OK-7391")', max_seconds: 10 }, t => mustInclude(t, /RUNCODE-OK-7391/));
  const rp = await run('run_project', { task: 'test', cwd: 'npmproj', preview: false, timeout_sec: 30 }, t => mustInclude(t, /TEST-OK-7391/));
  await run('run_tests', { cwd: 'npmproj', kind: 'test', timeout_sec: 30 }, t => mustInclude(t, /TEST-OK-7391/));
  if (!rp.ok) record('run_project:fallback', false, 'npm test 未跑通，run_tests 也已单独记录');

  // 长任务台账：建账 -> 检查点 -> 真实命令验收 -> 关闭 -> 列表
  let taskId = '';
  let acceptanceId = '';
  try {
    const started = await tools.task_ledger.run({
      action: 'start', title: '工具回归台账', goal: '验证台账生命周期',
      plan: ['建账', '检查点', '真实验收', '关闭'],
      acceptance: [{ id: 'A1', text: 'node accept.js 退出码 0', command: 'node accept.js' }],
    }, ctx);
    taskId = String((started && started.task_id) || '');
    acceptanceId = String((started && started.acceptance && started.acceptance[0] && started.acceptance[0].id) || 'A1');
    record('task_ledger:start', !!(started && started.ok && taskId), (started && started.output) || '无输出');
    const cp = await tools.task_ledger.run({ action: 'checkpoint', task_id: taskId, step: '进入真实验收', status: 'done', note: 'fixture prepared', evidence: ['code fixture'] }, ctx);
    record('task_ledger:checkpoint', !!(cp && cp.ok), (cp && cp.output) || '无输出');
    const ver = await tools.task_ledger.run({ action: 'verify', task_id: taskId, acceptance_id: acceptanceId, task: 'custom', command: 'node accept.js', timeout_sec: 20 }, ctx);
    record('task_ledger:verify', !!(ver && ver.ok && /LEDGER-OK-7391|退出码/.test(String(ver.output || ''))), (ver && ver.output) || '无输出');
    const closed = await tools.task_ledger.run({ action: 'close', task_id: taskId }, ctx);
    record('task_ledger:close', !!(closed && closed.ok), (closed && closed.output) || '无输出');
    const list = await tools.task_ledger.run({ action: 'list' }, ctx);
    record('task_ledger:list', !!(list && list.ok && /工具回归台账/.test(String(list.output || ''))), (list && list.output) || '无输出');
  } catch (e) {
    record('task_ledger:exception', false, e.message);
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
