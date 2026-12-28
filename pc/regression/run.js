'use strict';

// 回归用例运行器：把「已经踩过的坑」变成可重复执行的检查。
// 跑的是工具层真实调用，不是 mock：参数怎么给、文件怎么写、命令怎么跑，都跟线上一样。
// 用法：
//   node regression/run.js                 跑全部
//   node regression/run.js --only=run-cp   只跑一条
//   node regression/run.js --tag=env       只跑某类
// 有失败时退出码为 1，可以直接挂进门禁。

const fs = require('fs');
const path = require('path');

const ROOT = path.join(__dirname, '..');
const CASES = path.join(__dirname, 'cases.json');
const WORKSPACE = path.join(__dirname, 'work');

function parseArgs(argv) {
  const o = {};
  for (const a of argv.slice(2)) {
    const m = String(a).match(/^--([^=]+)=?(.*)$/);
    if (m) o[m[1]] = m[2] === '' ? true : m[2];
  }
  return o;
}

function ensureWorkspace() {
  fs.mkdirSync(WORKSPACE, { recursive: true });
  fs.writeFileSync(path.join(WORKSPACE, 'a.txt'), '这是回归测试用的文件\n里面包含回归两个字\n', 'utf8');
  fs.writeFileSync(path.join(WORKSPACE, 'eng.txt'), 'regression check 42\nsecond line\n', 'utf8');
}

// 每条用例跑之前把工作目录重置成干净状态，这样任意一条都能单独跑、顺序无关
function resetWorkspace() {
  try {
    for (const f of fs.readdirSync(WORKSPACE)) {
      const p = path.join(WORKSPACE, f);
      try { fs.rmSync(p, { recursive: true, force: true }); } catch (e) {}
    }
  } catch (e) {}
  ensureWorkspace();
}

function mask(v) {
  return String(v == null ? '' : v).replace(/\r?\n/g, ' ⏎ ').slice(0, 160);
}

function baseCtx(c) {
  return {
    workspace: WORKSPACE,
    // c.settings 用来覆盖个别设置项，方便造“模型路径写错”这类真实故障。
    settings: Object.assign({
      workspace: WORKSPACE,
      readPageChars: 8000,
      listCap: 200,
      toolOutCap: 20000,
      writeCap: 20,
      allowCodeExec: true,
    }, (c && c.settings) || {}),
    runId: 'regression-' + (c && c.id),
  };
}

// 三种用例：工具本身、命令执行链、纯函数。都按真实调用跑，不做假数据。
async function callCase(c) {
  const kind = c.kind || 'tool';
  if (kind === 'tool') {
    const file = path.join(ROOT, 'tools', c.tool + '.js');
    if (!fs.existsSync(file)) return { ok: false, output: '找不到工具文件 ' + c.tool + '.js' };
    const mod = require(file);
    return await mod.run(Object.assign({}, c.args || {}), baseCtx(c));
  }
  if (kind === 'runner') {
    const runner = require(path.join(ROOT, 'core', 'runner'));
    const r = await runner.runCommand(String((c.args || {}).command || ''), ROOT, (c.args || {}).timeout || 30000, {});
    return { ok: !!r.ok, output: String((r && r.output) || '') };
  }
  if (kind === 'fn') {
    const mod = require(path.join(ROOT, 'core', c.module + '.js'));
    const fn = mod[c.fn];
    if (typeof fn !== 'function') return { ok: false, output: 'core/' + c.module + '.js 里没有 ' + c.fn };
    const r = await fn.apply(null, c.argsArray || []);
    if (r && typeof r === 'object' && 'ok' in r) return { ok: !!r.ok, output: JSON.stringify(r) };
    return { ok: true, output: typeof r === 'string' ? r : JSON.stringify(r) };
  }
  return { ok: false, output: '未知用例类型 ' + kind };
}

async function runOne(c) {
  const t0 = Date.now();
  let r;
  try {
    r = await callCase(c);
  } catch (e) {
    r = { ok: false, output: String((e && e.message) || e) };
  }
  const ms = Date.now() - t0;
  const out = String((r && r.output) || '');
  const problems = [];
  const exp = c.expect || {};
  if (exp.ok !== undefined && !!r.ok !== !!exp.ok) problems.push('成功与否不符：期望 ' + (exp.ok ? '成功' : '失败') + '，实际 ' + (r.ok ? '成功' : '失败'));
  for (const s of exp.contains || []) if (!out.includes(s)) problems.push('输出里缺少「' + s + '」');
  for (const s of exp.notContains || []) if (out.includes(s)) problems.push('输出里不该出现「' + s + '」');
  if (exp.maxMs && ms > exp.maxMs) problems.push('太慢：' + ms + ' 毫秒，超过 ' + exp.maxMs);
  return { problems, ms, output: out, ok: !!(r && r.ok) };
}

(async () => {
  const args = parseArgs(process.argv);
  let all;
  try {
    all = JSON.parse(fs.readFileSync(CASES, 'utf8'));
  } catch (e) {
    console.log('读不到用例文件：' + CASES);
    process.exit(2);
  }
  let list = all.cases || [];
  if (args.only) list = list.filter(c => c.id === args.only);
  if (args.tag) list = list.filter(c => (c.tags || []).includes(args.tag));
  if (!list.length) {
    console.log('没有匹配的用例');
    process.exit(2);
  }
  ensureWorkspace();

  let pass = 0;
  const failed = [];
  console.log('共 ' + list.length + ' 条用例，工作目录 ' + WORKSPACE + '\n');
  for (const c of list) {
    resetWorkspace();
    const r = await runOne(c);
    if (!r.problems.length) {
      pass++;
      console.log('通过  ' + c.id.padEnd(22) + ' ' + String(r.ms).padStart(6) + 'ms  ' + c.title);
    } else {
      failed.push({ c, r });
      console.log('失败  ' + c.id.padEnd(22) + ' ' + String(r.ms).padStart(6) + 'ms  ' + c.title);
      for (const p of r.problems) console.log('        · ' + p);
      if (r.output) console.log('        实际输出：' + mask(r.output));
    }
  }

  console.log('\n结果：通过 ' + pass + ' / ' + list.length + (failed.length ? '，失败 ' + failed.length : ''));
  if (failed.length) {
    // 失败归属：是环境问题还是壳的问题，脚本直接给出来，不用人再猜
    const bank = require(path.join(ROOT, 'core', 'failure-bank'));
    for (const f of failed) {
      const c = bank.classify({ ok: false, error: f.r.problems.join('；'), output: f.r.output, expectOutput: true });
      console.log('  · ' + f.c.id + ' 归因：' + (c.kind || '未知') + '（' + c.why + '）');
    }
    process.exit(1);
  }
  process.exit(0);
})();
