'use strict';

// 补齐上一轮漏掉的 6 个工具，并做多动作串联（台账全流程）。
// 用法：node tools-extra.js --only 名字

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
  try { Object.assign(base, JSON.parse(fs.readFileSync(p, 'utf8'))); } catch (e) {}
  base.workspace = WS;
  base.allowCodeExec = true;
  base.sandboxTrackChanges = true;
  base.codeTimeoutSec = 120;
  return base;
}
const settings = loadSettings();

async function fetchText(url, timeout, headers) {
  const r = await fetch(url, {
    headers: Object.assign({ 'User-Agent': 'Mozilla/5.0 AICoder' }, headers || {}),
    signal: AbortSignal.timeout(Number(timeout) || 15000),
    redirect: 'follow',
  });
  return await r.text();
}

function ctx(extra) {
  return Object.assign({ workspace: WS, settings, runId: 'extra', fetchText }, extra || {});
}

function prepare() {
  fs.mkdirSync(OUT, { recursive: true });
  fs.mkdirSync(WS, { recursive: true });
  const pkg = path.join(WS, 'package.json');
  let p = {};
  try { p = JSON.parse(fs.readFileSync(pkg, 'utf8')); } catch (e) {}
  p.name = p.name || 'smoke';
  p.version = p.version || '1.0.0';
  p.scripts = Object.assign({}, p.scripts, { test: 'node -e "console.log(1+1)"' });
  fs.writeFileSync(pkg, JSON.stringify(p, null, 2), 'utf8');
  fs.writeFileSync(path.join(WS, 'hello.txt'), '这是原始内容\n第二行\n第三行\n', 'utf8');
  if (!fs.existsSync(path.join(WS, 'img.png'))) {
    const src = 'D:/codeagent/build/shot-final.png';
    if (fs.existsSync(src)) fs.copyFileSync(src, path.join(WS, 'img.png'));
  }
}

async function run(name, args) {
  const file = path.join(ROOT, 'tools', name + '.js');
  let r;
  try {
    const mod = require(file);
    r = await mod.run(args, ctx());
  } catch (e) {
    r = { ok: false, output: '抛异常：' + String((e && e.message) || e) };
  }
  return r;
}

function show(tag, name, ms, r) {
  const ok = !!(r && r.ok);
  const out = String((r && r.output) || '').replace(/\s+/g, ' ');
  console.log((ok ? '成功  ' : '失败  ') + tag.padEnd(28) + String(ms).padStart(7) + 'ms  ' + out.slice(0, 110));
  return ok;
}

(async () => {
  prepare();
  const only = arg('only');
  const results = [];
  const t = async (tag, name, args) => {
    if (only && !tag.includes(only) && name !== only) return;
    const t0 = Date.now();
    const r = await run(name, args);
    const ms = Date.now() - t0;
    const ok = show(tag, name, ms, r);
    results.push({ tag, name, ok, ms, head: String((r && r.output) || '').replace(/\s+/g, ' ').slice(0, 300) });
    return r;
  };

  // 1. 任务台账：完整走一遍 建任务 → 中间记录 → 验收 → 列表 → 查状态 → 关闭
  if (!only || only === 'task_ledger') {
    const t0 = Date.now();
    const started = await run('task_ledger', { action: 'start', task: '冒烟：把说明文件补齐', acceptance: ['说明文件里写清了这一版改了什么', '文件能正常打开'] });
    const okStart = show('台账-建任务', 'task_ledger', Date.now() - t0, started);
    const tid = String((started && started.task_id) || '');
    results.push({ tag: '台账-建任务', name: 'task_ledger', ok: okStart, ms: Date.now() - t0, head: String(started.output || '').slice(0, 200) });
    await t('台账-记进度', 'task_ledger', { action: 'checkpoint', task_id: tid, text: '写完第三章', status: 'doing' });
    await t('台账-记验收A1', 'task_ledger', { action: 'verify', task_id: tid, acceptance_id: 'a1' });
    await t('台账-记验收A2', 'task_ledger', { action: 'verify', task_id: tid, acceptance_id: 'a2' });
    await t('台账-列表', 'task_ledger', { action: 'list', limit: 5 });
    await t('台账-查状态', 'task_ledger', { action: 'status', task_id: tid });
    await t('台账-关闭', 'task_ledger', { action: 'close', task_id: tid });
  }

  // 2. 跑工程
  await t('跑工程-项目测试', 'run_project', { task: 'test', timeout_sec: 90 });
  await t('跑工程-自定义命令', 'run_project', { task: 'custom', command: 'echo 项目命令跑通了', timeout_sec: 60 });

  // 3. 生成视频（本机没装视频模型时应当如实说明缺什么）
  await t('生成视频', 'video_generate', { prompt: '城市夜景缓慢推进', out: '_out/gen-video.mp4', frames: 8, steps: 4, width: 256, height: 256 });

  // 4. 安装运行环境（测两件事：空参数怎么提示、给了地址能不能装）
  await t('装运行环境-空参数', 'runtime_bootstrap', {});
  await t('装运行环境-假地址', 'runtime_bootstrap', { name: '冒烟工具', url: 'https://example.com/not-exist.zip' });

  fs.writeFileSync(path.join(WS, 'extra-report.json'), JSON.stringify(results, null, 2), 'utf8');
  const bad = results.filter(x => !x.ok);
  console.log('\n补齐组：' + (results.length - bad.length) + '/' + results.length + ' 成功');
  if (bad.length) console.log('失败：' + bad.map(x => x.tag).join('、'));
})();
