'use strict';

const fs = require('fs');
const path = require('path');
const { inside, run } = require('./_common');

function langFromFile(file) {
  const ext = path.extname(file).toLowerCase();
  if (['.js', '.mjs', '.cjs', '.ts'].includes(ext)) return 'node';
  if (['.py'].includes(ext)) return 'python';
  if (['.ps1'].includes(ext)) return 'pwsh';
  return '';
}

module.exports = {
  name: 'run_code',
  description: '在用户工作区内执行代码并回收输出，用于验证代码能否运行。默认关闭，必须在设置里勾选“允许代码执行工具（高风险）”才可用；无 shell 拼接，带超时和输出上限。',
  parameters: {
    type: 'object',
    properties: {
      lang: { type: 'string', enum: ['node', 'python', 'pwsh'], description: '语言；给了 path 时可省略' },
      code: { type: 'string', description: '要执行的代码' },
      path: { type: 'string', description: '可选：执行工作区内已有脚本，而不是 code' },
      max_seconds: { type: 'integer', description: '超时秒数，默认 120，最多 600' },
      args: { type: 'array', items: { type: 'string' }, description: '传给脚本的参数' },
    },
  },
  async run(input, ctx) {
    const settings = ctx.settings || {};
    if (!settings.allowCodeExec) return { ok: false, output: '代码执行工具未启用：到「设置 → 工具与动态参数」勾选“允许代码执行工具（高风险）”并保存' };
    const ws = path.resolve(ctx.workspace || '.');
    const maxSec = Math.max(1, Math.min(600, Number(input.max_seconds) || Number(settings.codeTimeoutSec) || 120));
    let lang = String(input.lang || '').toLowerCase();
    let file = '';
    if (input.path) {
      file = inside(ws, input.path);
      if (!fs.existsSync(file)) return { ok: false, output: '脚本不存在：' + input.path };
      lang = lang || langFromFile(file);
      if (!lang) return { ok: false, output: '无法从扩展名判断语言，请传 lang' };
    }
    const code = String(input.code || '');
    if (!file && !code) return { ok: false, output: '需要 code 或 path' };
    if (code.length > 100000) return { ok: false, output: 'code 超过 100KB' };
    if (!['node', 'python', 'pwsh'].includes(lang)) return { ok: false, output: 'lang 只支持 node/python/pwsh' };
    const argv = (Array.isArray(input.args) ? input.args : []).map(String).slice(0, 20);

    let r;
    if (lang === 'node') {
      r = file
        ? await run(process.execPath, [file].concat(argv), { cwd: ws, timeout: maxSec, cap: 24000 })
        : await run(process.execPath, ['-e', code].concat(argv), { cwd: ws, timeout: maxSec, cap: 24000 });
    } else if (lang === 'python') {
      r = await run('python', (file ? [file] : ['-c', code]).concat(argv), { cwd: ws, timeout: maxSec, cap: 24000 });
      if (!r.ok && /ENOENT|not found/i.test(r.error || '')) r = await run('py', ['-3'].concat(file ? [file] : ['-c', code]).concat(argv), { cwd: ws, timeout: maxSec, cap: 24000 });
    } else {
      r = await run('pwsh', ['-NoProfile', '-NonInteractive'].concat(file ? ['-File', file] : ['-Command', code]).concat(argv), { cwd: ws, timeout: maxSec, cap: 24000 });
    }
    const body = [(r.stdout || '').trim(), (r.stderr || '').trim()].filter(Boolean).join('\n');
    const head = r.timedOut ? '超时（' + maxSec + 's）已终止' : '退出码 ' + r.code;
    return { ok: r.ok, output: head + '\n' + (body || '(没有输出)').slice(0, 24000) };
  },
};
