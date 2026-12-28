#!/usr/bin/env node
'use strict';

// 真实工具回归：在独立工作区里调用 20 个没有直接自动化用例的工具。
// 需要本机 Windows、项目 runtime/ffmpeg、联网；music_analyze 需要辅助模型服务。
// 用法：node scripts/tool-regression-live.js
const fs = require('fs');
const path = require('path');
const os = require('os');
const crypto = require('crypto');
const Module = require('module');

const ROOT = path.resolve(__dirname, '..');
const WS = path.resolve(ROOT, '..', 'tmp', 'tool-regression-0185');
const APPDATA = path.resolve(ROOT, '..', 'tmp', 'tool-regression-appdata');
const NODE = process.execPath;

// 让 core/store 在纯 Node 下也能跑：用临时 appData 隔离知识库，不污染用户数据。
const origLoad = Module._load;
Module._load = function (request, parent, isMain) {
  if (request === 'electron') return { app: { getPath: () => APPDATA } };
  return origLoad.call(this, request, parent, isMain);
};

const tools = {};
for (const n of ['audio_edit', 'binary_inspect', 'code_outline', 'dependency_audit', 'document_extract', 'edit_file', 'file_info', 'glob_files', 'grep_files', 'http_audit', 'http_request', 'kb_add', 'kb_list', 'kb_remove', 'kb_search', 'mcp_call', 'mcp_list', 'multi_edit', 'music_analyze', 'security_audit']) {
  tools[n] = require(path.join(ROOT, 'tools', n + '.js'));
}

const realSettingsPath = path.join(process.env.APPDATA || path.join(os.homedir(), 'AppData', 'Roaming'), 'AICoder', 'settings.json');
let realSettings = {};
try { realSettings = JSON.parse(fs.readFileSync(realSettingsPath, 'utf8')); } catch (_) {}

const settings = Object.assign({}, realSettings, {
  mcpServers: JSON.stringify([{ name: 'echo-fixture', command: NODE, args: [path.join(WS, 'mcp', 'echo-server.js')], cwd: WS }]),
  mcpTimeoutSec: 30,
  toolOutputCap: 60000,
});

const ctx = { workspace: WS, settings, base: '', signal: null };

const results = [];
function record(name, ok, detail) {
  results.push({ name, ok, detail: String(detail || '') });
  console.log((ok ? 'PASS ' : 'FAIL ') + name + ' | ' + String(detail || '').replace(/\n/g, ' / ').slice(0, 220));
}

async function run(name, args, check, expectFail) {
  let r;
  try { r = await tools[name].run(args || {}, ctx); } catch (e) { r = { ok: false, output: '抛出异常：' + e.message }; }
  const text = String((r && (r.output || r.text)) || '');
  let passed = expectFail ? (!!r && r.ok === false) : (!!r && r.ok !== false);
  let why = '';
  try { why = check ? (check(text, r) || '') : ''; } catch (e) { why = '校验异常：' + e.message; }
  if (passed && why) passed = false;
  record(name + (expectFail ? ':期望失败' : ''), passed, why || text.slice(0, 180));
  return { r, text };
}

function mustInclude(text, re) {
  return re.test(text) ? '' : '缺少预期内容：' + re;
}

(async () => {
  fs.rmSync(path.join(APPDATA, 'AICoder', 'knowledge'), { recursive: true, force: true });
  fs.rmSync(path.join(WS, 'out'), { recursive: true, force: true });
  fs.writeFileSync(path.join(WS, 'edit', 'a.txt'), 'alpha old line\nkeep me\n', 'utf8');
  fs.writeFileSync(path.join(WS, 'edit', 'b.txt'), 'beta old line\nkeep me\n', 'utf8');

  await run('audio_edit', { mode: 'convert', path: 'audio/tone.mp3', out: 'out/tone.m4a', bitrate: '96k' }, t => mustInclude(t, /已生成/));
  await run('audio_edit', { mode: 'trim', path: 'audio/tone.mp3', start: 0, end: 1.5, out: 'out/trim.mp3' }, t => mustInclude(t, /已生成/));
  await run('audio_edit', { mode: 'merge', paths: ['audio/tone.mp3', 'out/trim.mp3'], out: 'out/merged.m4a' }, t => mustInclude(t, /已生成/));
  for (const f of ['out/tone.m4a', 'out/trim.mp3', 'out/merged.m4a']) {
    if (!fs.existsSync(path.join(WS, f)) || fs.statSync(path.join(WS, f)).size < 100) record('audio_edit:file:' + f, false, '产物缺失或过小');
  }

  await run('binary_inspect', { path: 'bin/notepad.exe', max_mb: 4, strings: true }, t => mustInclude(t, /PE|架构|节区/));
  await run('code_outline', { path: 'code', max_files: 10 }, t => mustInclude(t, /ToolRunner|Worker|helper|add/));
  await run('dependency_audit', { path: 'dep', max_packages: 10 }, t => mustInclude(t, /lodash|漏洞|依赖|advis/i));
  await run('document_extract', { path: 'docs/sample.html' }, t => mustInclude(t, /DOC-HTML-5521/));
  await run('document_extract', { path: 'docs/sample.csv' }, t => mustInclude(t, /alpha|beta/));

  const before = fs.readFileSync(path.join(WS, 'edit', 'a.txt'), 'utf8');
  await run('edit_file', { path: 'edit/a.txt', old: 'alpha old line', new: 'alpha new line', dry_run: true }, t => mustInclude(t, /匹配|dry|预览|1/));
  if (fs.readFileSync(path.join(WS, 'edit', 'a.txt'), 'utf8') !== before) record('edit_file:dry_run', false, 'dry_run 仍写盘');
  await run('edit_file', { path: 'edit/a.txt', old: 'alpha old line', new: 'alpha new line' }, t => mustInclude(t, /已|替换|写入/));
  if (!fs.readFileSync(path.join(WS, 'edit', 'a.txt'), 'utf8').includes('alpha new line')) record('edit_file:write', false, '替换未生效');

  const expectHash = crypto.createHash('sha256').update(fs.readFileSync(path.join(WS, 'notes.md'))).digest('hex');
  await run('file_info', { path: 'notes.md', hash: true, preview_lines: 3 }, t => (t.includes(expectHash) ? '' : 'SHA-256 不一致'));
  await run('glob_files', { pattern: '**/*.js', path: '.', limit: 50 }, t => mustInclude(t, /sample\.js/));
  await run('grep_files', { pattern: 'TOOLREG-KB-7391', path: '.', limit: 10 }, t => mustInclude(t, /notes\.md/));

  await run('http_audit', { url: 'https://docs.openalex.org' }, t => mustInclude(t, /HSTS|CSP|X-Frame|安全|评分|头/));
  await run('http_request', { url: 'https://docs.openalex.org', method: 'GET', timeout_ms: 30000, max_bytes: 200000, follow_redirects: true }, t => mustInclude(t, /200/));

  const added = await run('kb_add', { path: 'notes.md', title: '工具回归资料' }, t => mustInclude(t, /已加入知识库/));
  await run('kb_list', { top_n: 20 }, t => mustInclude(t, /工具回归资料/));
  await run('kb_search', { query: 'TOOLREG-KB-7391', top_n: 4 }, t => mustInclude(t, /TOOLREG-KB-7391/));
  const idMatch = added.text.match(/（([^）]+)）|id[:：]\s*(\S+)/);
  let docId = '';
  try {
    const listText = (await tools.kb_list.run({ top_n: 20 }, ctx)).output;
    const m = listText.match(/^(k[a-z0-9]+)\s/m);
    if (m) docId = m[1];
  } catch (_) {}
  await run('kb_remove', docId ? { id: docId } : { title: '工具回归资料' }, t => mustInclude(t, /已删除|删除/));
  await run('kb_list', { top_n: 20 }, t => (/工具回归资料/.test(t) ? '删除后仍能列出' : ''));

  await run('mcp_list', {}, t => mustInclude(t, /echo-fixture|echo/));
  await run('mcp_call', { server: 'echo-fixture', tool: 'echo', arguments: { text: 'MCP-REAL-8802' } }, t => mustInclude(t, /ECHO:MCP-REAL-8802/));

  await run('multi_edit', { edits: [{ path: 'edit/a.txt', old: 'keep me', new: 'keep both' }, { path: 'edit/b.txt', old: 'keep me', new: 'keep both' }], dry_run: true }, t => ((/未写盘/.test(t) && /a\.txt/.test(t) && /b\.txt/.test(t)) ? '' : 'dry_run 报告缺少未写盘或两个文件'));
  await run('multi_edit', { edits: [{ path: 'edit/a.txt', old: 'keep me', new: 'keep both' }, { path: 'edit/b.txt', old: 'keep me', new: 'keep both' }], dry_run: false }, t => mustInclude(t, /2|已|写入/));
  for (const f of ['a.txt', 'b.txt']) {
    if (!fs.readFileSync(path.join(WS, 'edit', f), 'utf8').includes('keep both')) record('multi_edit:write:' + f, false, '写入未生效');
  }
  const snapshotA = fs.readFileSync(path.join(WS, 'edit', 'a.txt'), 'utf8');
  await run('multi_edit', { edits: [{ path: 'edit/a.txt', old: 'keep both', new: 'SHOULD_NOT_WRITE' }, { path: 'edit/b.txt', old: 'not-exist-xyz', new: 'x' }], dry_run: false }, t => mustInclude(t, /整批未写盘/), true);
  if (fs.readFileSync(path.join(WS, 'edit', 'a.txt'), 'utf8') !== snapshotA) record('multi_edit:rollback', false, '整批失败时仍写了第一个文件');

  await run('music_analyze', { path: 'audio/tone.mp3', prompt: '这是什么声音？只描述能听到的内容。' }, t => (t.length > 60 ? '' : '模型输出过短'));
  await run('security_audit', { path: 'audit', min_severity: 'info', max_files: 20 }, t => mustInclude(t, /exec|eval|硬编码|密钥|命令注入|风险/));

  const failed = results.filter(x => !x.ok);
  const evidence = { at: new Date().toISOString(), version: require(path.join(ROOT, 'package.json')).version, total: results.length, failed: failed.length, results };
  fs.writeFileSync(path.join(WS, 'evidence.json'), JSON.stringify(evidence, null, 2), 'utf8');
  console.log('\n总计 ' + results.length + '，失败 ' + failed.length + '；证据 ' + path.join(WS, 'evidence.json'));
  process.exit(failed.length ? 1 : 0);
})().catch(e => { console.error('HARNESS_FAIL', e); process.exit(2); });
