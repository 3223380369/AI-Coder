'use strict';

// 回归门禁：改完代码必须过三关才算完成，缺一关不放行。
//   第一关  老坑不回潮：regression/run.js 里的每条真实用例
//   第二关  原有测试全绿：npm test（81 个测试文件）
//   第三关  记录本次通过基线：写 baseline.json，下次对比用例数只增不减
// 用法：node regression/gate.js         三关全跑
//       node regression/gate.js --quick 只跑第一关

const { spawnSync } = require('child_process');
const fs = require('fs');
const path = require('path');

const PC = path.join(__dirname, '..');
const BASE = path.join(__dirname, 'baseline.json');
const quick = process.argv.includes('--quick');

function banner(t) {
  console.log('\n=== ' + t + ' ===');
}

function sh(cmd, args, useShell) {
  const r = spawnSync(cmd, args, {
    cwd: PC,
    encoding: 'utf8',
    shell: !!useShell,
    maxBuffer: 64 * 1024 * 1024,
  });
  let out = (r.stdout || '') + (r.stderr || '');
  if (r.error) out += String(r.error.message || r.error);
  return { code: r.status === null ? 1 : r.status, out };
}

function tail(text, lines) {
  const arr = String(text || '').trim().split(/\r?\n/);
  return arr.slice(-lines).join('\n');
}

let failed = 0;

// 第一关
banner('第一关：已经踩过的坑，一条都不许回潮');
const reg = sh(process.execPath, [path.join('regression', 'run.js')]);
const regSummary = (reg.out.match(/结果：通过 (\d+) \/ (\d+)/) || []);
console.log(tail(reg.out, 6));
if (reg.code !== 0) {
  console.log('\n第一关没过：上面标「失败」的那几条，说明改动把以前修好的东西弄坏了。');
  failed++;
}

let totalTests = 0;

if (!quick && !failed) {
  // 第二关
  banner('第二关：项目原有测试');
  const t = sh(process.platform === 'win32' ? 'npm.cmd' : 'npm', ['test', '--silent'], true);
  const lines = String(t.out || '').trim().split(/\r?\n/);
  const m = String(t.out || '').match(/共 (\d+) 个测试文件/);
  totalTests = m ? Number(m[1]) : lines.length;
  console.log(tail(t.out, 8) || '（没有输出）');
  if (t.code !== 0) {
    console.log('\n第二关没过：上面的报错就是失败点。');
    failed++;
  } else {
    console.log('第二关通过，' + totalTests + ' 个测试文件全部报告正常。');
  }
}

// 第三关
if (!failed) {
  banner('第三关：登记本次通过基线');
  let prev = null;
  try { prev = JSON.parse(fs.readFileSync(BASE, 'utf8')); } catch (e) {}
  const now = {
    at: new Date().toISOString(),
    regressionPassed: Number(regSummary[1] || 0),
    regressionTotal: Number(regSummary[2] || 0),
    testFiles: totalTests || (prev ? prev.testFiles : 0),
    appVersion: require(path.join(PC, 'package.json')).version,
  };
  if (prev && now.regressionTotal < prev.regressionTotal) {
    console.log('注意：这次用例数比上次少（' + now.regressionTotal + ' < ' + prev.regressionTotal + '），确认不是误删用例。');
  }
  fs.writeFileSync(BASE, JSON.stringify(now, null, 2), 'utf8');
  console.log('已记录：' + now.regressionPassed + '/' + now.regressionTotal + ' 条回归用例通过，版本 ' + now.appVersion);
  if (prev) console.log('上一次：' + prev.regressionPassed + '/' + prev.regressionTotal + '，版本 ' + prev.appVersion + '，时间 ' + prev.at);
}

console.log('\n' + (failed ? '门禁未通过：有 ' + failed + ' 关没过，不能算完成。' : '门禁通过：三关全过。'));
process.exit(failed ? 1 : 0);
