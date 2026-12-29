'use strict';

// 工具全量实跑：60 个工具逐个用真实参数调用，产出真实文件，不看代码推断。
// 分四组跑，因为依赖不同：
//   a 不需要模型也不需要网络     b 需要网络
//   c 需要本地模型（吃内存）     d 需要外部产物或工程（安卓/桌面程序）
// 用法：node tools-smoke.js --group=a
// 结果写到 smoke-report.json，逐条带耗时与真实输出摘要。

const fs = require('fs');
const path = require('path');

const ROOT = 'D:/codeagent/pc';
const WS = 'D:/codeagent/smoke';
const OUT = path.join(WS, '_out');

function arg(name, def) {
  const i = process.argv.indexOf('--' + name);
  return i > 0 ? process.argv[i + 1] : def;
}

function loadSettings() {
  const base = Object.assign({}, require(path.join(ROOT, 'core', 'settings-schema')).DEFAULTS);
  const p = path.join(process.env.APPDATA || '', 'AICoder', 'settings.json');
  try {
    Object.assign(base, JSON.parse(fs.readFileSync(p, 'utf8')));
  } catch (e) {}
  base.workspace = WS;
  base.allowCodeExec = true;
  base.sandboxTrackChanges = true;
  base.codeTimeoutSec = 120;
  return base;
}

const settings = loadSettings();

function prepare() {
  fs.mkdirSync(OUT, { recursive: true });
  fs.mkdirSync(path.join(WS, 'code'), { recursive: true });
  fs.writeFileSync(path.join(WS, 'hello.txt'), '这是原始内容\n第二行\n第三行\n', 'utf8');
  fs.writeFileSync(path.join(WS, 'note.md'), '# 说明\n\n这是测试文档，里面包含测试两个字。\n\n- 第一条\n- 第二条\n', 'utf8');
  fs.writeFileSync(path.join(WS, 'data.csv'), 'name,age\n张三,20\n李四,31\n', 'utf8');
  fs.writeFileSync(path.join(WS, 'package.json'), JSON.stringify({ name: 'smoke', version: '1.0.0', dependencies: { 'left-pad': '1.3.0' } }, null, 2), 'utf8');
  fs.writeFileSync(path.join(WS, 'code', 'sample.js'), [
    'function add(a, b) {',
    '  return a + b;',
    '}',
    'function bad(x) {',
    '  if (x = 1) return true;',
    '  return false;',
    '}',
    'module.exports = { add, bad };',
  ].join('\n'), 'utf8');
  return true;
}

function ensureImage() {
  const dst = path.join(WS, 'img.png');
  if (fs.existsSync(dst)) return;
  const src = 'D:/codeagent/build/shot-final.png';
  if (fs.existsSync(src)) {
    fs.copyFileSync(src, dst);
    return;
  }
  fs.writeFileSync(dst, Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==', 'base64'));
}

// 真实联网抓取，和程序里注入的那份语义一致：给网址和超时，返回正文文本
async function fetchText(url, timeout, headers) {
  const r = await fetch(url, {
    headers: Object.assign({ 'User-Agent': 'Mozilla/5.0 AICoder' }, headers || {}),
    signal: AbortSignal.timeout(Number(timeout) || 15000),
    redirect: 'follow',
  });
  return await r.text();
}

function ctx(extra) {
  return Object.assign({ workspace: WS, settings, runId: 'smoke', fetchText }, extra || {});
}

const A = [
  { name: 'read_file', args: { path: 'hello.txt' }, file: true },
  { name: 'write_file', args: { path: '_out/written.txt', content: '这是写入测试\n' }, file: true },
  { name: 'list_dir', args: { path: '.' }, file: true },
  { name: 'glob_files', args: { pattern: '**/*.txt' } },
  { name: 'grep_files', args: { path: '.', pattern: '测试' } },
  { name: 'file_info', args: { path: 'hello.txt' } },
  { name: 'edit_file', args: { path: 'hello.txt', old: '这是原始内容', new: '这是改过的内容' } },
  { name: 'multi_edit', args: { edits: [{ path: 'hello.txt', old: '第二行', new: '第二行改' }] } },
  { name: 'apply_patch', args: { path: 'hello.txt', start_line: 3, end_line: 3, content: '第三行替换\n' } },
  { name: 'document_extract', args: { path: 'note.md' } },
  { name: 'code_outline', args: { path: 'code/sample.js' } },
  { name: 'project_index', args: { path: '.' } },
  { name: 'run_code', args: { lang: 'node', code: 'console.log(2+3)' } },
  { name: 'run_command', args: { command: 'ls' }, file: true },
  { name: 'binary_inspect', args: { path: 'img.png' } },
  { name: 'media_probe', args: { path: 'img.png' } },
  { name: 'kb_add', args: { path: 'note.md', title: '冒烟测试文档' } },
  { name: 'kb_list', args: {} },
  { name: 'kb_search', args: { query: '测试' } },
  { name: 'memory_note', args: { text: '这是一条冒烟测试记忆', kind: 'test' } },
  { name: 'memory_list', args: {} },
  { name: 'skill_list', args: {} },
  { name: 'mcp_list', args: {} },
  { name: 'sandbox_doctor', args: {} },
  { name: 'sandbox_repair', args: { packages: [] } },
  { name: 'dependency_audit', args: { path: '.' } },
  { name: 'security_audit', args: { path: '.' } },
  { name: 'design_guide', args: { style: '简洁' } },
  { name: 'run_tests', args: { command: 'echo run-tests-ok' } },
  { name: 'move_file', args: { from: '_out/written.txt', to: '_out/moved.txt' } },
  { name: 'delete_file', args: { path: '_out/moved.txt' } },
];

const B = [
  { name: 'search_web', args: { query: '今天深圳天气', max_results: 3 }, file: true },
  { name: 'fetch_url', args: { url: 'https://example.com' }, file: true },
  { name: 'http_request', args: { url: 'https://example.com', method: 'GET' } },
  { name: 'http_audit', args: { url: 'https://example.com' } },
  { name: 'download_file', args: { url: 'https://example.com', path: '_out/example.html' } },
  { name: 'web_render', args: { target: 'https://example.com' } },
  { name: 'web_autotest', args: { target: 'https://example.com', steps: [] } },
];

const C = [
  { name: 'image_generate', args: { prompt: '一只橘猫坐在窗台上', out: '_out/cat.png', width: 512, height: 512, steps: 8 } },
  { name: 'image_edit', args: { path: 'img.png', out: '_out/img-edit.png', mode: 'resize', width: 256, height: 256 } },
  { name: 'tts_file', args: { text: '这是语音合成测试', path: '_out/tts.wav' } },
  { name: 'audio_transcribe', args: { path: '_out/tts.wav' } },
  { name: 'translate_text', args: { text: '今天天气很好', target: 'en', out: '_out/trans.txt' } },
  { name: 'audio_edit', args: { mode: 'trim', path: '_out/tts.wav', out: '_out/tts-trim.wav', start: 0, end: 1 } },
  { name: 'music_analyze', args: { path: '_out/tts.wav', prompt: '' } },
  { name: 'code_task', args: { task: '把 code/sample.js 里的赋值判断改成比较', files: ['code/sample.js'], apply: true } },
];

const D = [
  { name: 'apk_verify', args: { apk: arg('apk', 'D:/codeagent/proj/app/build/outputs/apk/release/app-release.apk') } },
  { name: 'app_verify', args: { exe: arg('exe', 'D:/codeagent/pc/dist/AI码匠-0.4.0-win-x64.exe'), keep: true, wait_ms: 8000 } },
];

const E = [
  { name: 'video_compose', args: { images: ['_out/cat.png'], audio: '_out/tts.wav', out: '_out/video.mp4', duration: 3 } },
  { name: 'video_edit', args: { path: '_out/video.mp4', mode: 'trim', out: '_out/video-trim.mp4', start: 0, end: 2 } },
  { name: 'music_generate', args: { prompt: '轻快的钢琴小品', path: '_out/music.wav', duration: 10 } },
  { name: 'kb_remove', args: { title: '冒烟测试文档' } },
  { name: 'skill_read', args: { skill: '不存在的技能' } },
  { name: 'mcp_call', args: { server: '不存在的服务', tool: 'x' } },
];

const GROUPS = { a: A, b: B, c: C, d: D, e: E };

(async () => {
  const g = arg('group', 'a');
  const only = arg('only');
  const list = (GROUPS[g] || []).filter(c => !only || c.name === only);
  if (!list.length) {
    console.log('没有要跑的工具');
    process.exit(2);
  }
  prepare();
  ensureImage();
  const results = [];
  for (const c of list) {
    const file = path.join(ROOT, 'tools', c.name + '.js');
    let mode = '独立文件';
    let mod = null;
    if (fs.existsSync(file)) {
      mod = require(file);
    } else {
      mode = '核心工具';
    }
    const t0 = Date.now();
    let r;
    try {
      if (mode === '独立文件') {
        r = await mod.run(Object.assign({}, c.args), ctx());
      } else {
        const agent = require(path.join(ROOT, 'core', 'agent'));
        r = await agent.execTool(Object.assign({ tool: c.name }, c.args), ctx());
      }
    } catch (e) {
      r = { ok: false, output: '抛异常：' + String((e && e.message) || e) };
    }
    const ms = Date.now() - t0;
    const out = String((r && r.output) || '');
    const ok = !!(r && r.ok);
    results.push({ name: c.name, mode, ok, ms, chars: out.length, head: out.replace(/\s+/g, ' ').slice(0, 180), files: (r && r.files) || [] });
    console.log((ok ? '成功  ' : '失败  ') + c.name.padEnd(20) + String(ms).padStart(7) + 'ms  ' + out.replace(/\s+/g, ' ').slice(0, 90));
  }
  const rf = path.join(WS, 'smoke-' + g + '.json');
  fs.writeFileSync(rf, JSON.stringify(results, null, 2), 'utf8');
  const bad = results.filter(x => !x.ok);
  console.log('\n' + g.toUpperCase() + ' 组：' + (results.length - bad.length) + '/' + results.length + ' 成功，报告 ' + rf);
  if (bad.length) console.log('失败：' + bad.map(x => x.name).join('、'));
})();
