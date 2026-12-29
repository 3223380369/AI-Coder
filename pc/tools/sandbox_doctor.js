'use strict';

const { execFile } = require('child_process');
const store = require('../core/store');
const sandbox = require('../core/sandbox');
const container = require('../core/container');
const toolchains = require('../core/toolchains');

const CHECKS = [
  ['node', 'Node.js', 'node --version'],
  ['npm', 'npm', 'npm --version'],
  ['pnpm', 'pnpm', 'pnpm --version'],
  ['yarn', 'yarn', 'yarn --version'],
  ['bun', 'bun', 'bun --version'],
  ['python', 'Python', 'python --version'],
  ['py', 'Python Launcher', 'py -3 --version'],
  ['dotnet', '.NET SDK', 'dotnet --list-sdks'],
  ['java', 'Java', 'java -version'],
  ['javac', 'javac', 'javac -version'],
  ['go', 'Go', 'go version'],
  ['cargo', 'Cargo', 'cargo --version'],
  ['rustc', 'Rust', 'rustc --version'],
  ['ruby', 'Ruby', 'ruby --version'],
  ['php', 'PHP', 'php --version'],
  ['perl', 'Perl', 'perl --version'],
  ['gcc', 'GCC', 'gcc --version'],
  ['g++', 'G++', 'g++ --version'],
  ['clang', 'Clang', 'clang --version'],
  ['cmake', 'CMake', 'cmake --version'],
  ['make', 'Make', 'make --version'],
  ['pwsh', 'PowerShell 7', 'pwsh --version'],
  ['bash', 'Bash', 'bash --version'],
  ['docker', 'Docker', 'docker version --format "{{.Server.Version}}"'],
  ['wsl', 'WSL', 'wsl -l -q'],
];

function cleanOutput(text) {
  return String(text || '')
    .replace(/\0/g, '')
    .replace(/\r/g, '')
    .split('\n')
    .map(x => x.trim())
    .filter(Boolean)
    .slice(0, 6)
    .join(' | ');
}

function decodeBuffer(buf) {
  const b = Buffer.from(buf || []);
  if (!b.length) return '';
  // WSL 在中文 Windows 上可能输出 UTF-16LE；其余命令由 chcp 65001 统一为 UTF-8。
  if (b.includes(0)) return b.toString('utf16le');
  return b.toString('utf8');
}

function probe(command, timeoutMs, env) {
  return new Promise(resolve => {
    const comspec = process.env.ComSpec || process.env.COMSPEC || 'cmd.exe';
    const shellArgs = process.platform === 'win32'
      ? ['/d', '/s', '/c', 'chcp 65001 >nul & ' + command]
      : ['-lc', command];
    execFile(comspec, shellArgs, {
      timeout: timeoutMs || 8000,
      windowsHide: true,
      maxBuffer: 1024 * 1024,
      encoding: 'buffer',
      env: Object.assign({}, process.env, env || {}),
    }, (err, stdout, stderr) => {
      const out = cleanOutput([decodeBuffer(stdout), decodeBuffer(stderr)].filter(Boolean).join('\n'));
      resolve({ ok: !err, out, code: err && typeof err.code === 'number' ? err.code : (err ? -1 : 0) });
    });
  });
}

function line(name, label, r) {
  let detail = r.out;
  if (!r.ok && (!detail || /�/.test(detail))) detail = '未安装/不可用';
  if (detail && detail.length > 180) detail = detail.slice(0, 180) + '…';
  return (r.ok ? '  ✓ ' : '  ✗ ') + name.padEnd(8, ' ') + ' ' + label.padEnd(15, ' ') + ' ' + (detail || '(无版本输出)');
}

module.exports = {
  name: 'sandbox_doctor',
  description: '只读检测本机执行环境：Node/npm/pnpm/yarn/bun、Python、.NET、Java、Go、Rust、Ruby、PHP、Perl、C/C++、CMake、Make、PowerShell、Bash、Docker、WSL，以及当前沙盒开关和隔离状态。用于在执行项目/代码前判断“这台机器到底能跑什么”，不执行用户代码。',
  parameters: {
    type: 'object',
    properties: {
      timeout_sec: { type: 'integer', description: '单个运行时探测超时秒数，默认 8' },
    },
    required: [],
  },
  async run(args, ctx) {
    const settings = (ctx && ctx.settings) || store.getSettings();
    let workspace = '';
    try { workspace = sandbox.workspaceRoot((ctx && ctx.workspace) || store.workspace()); }
    catch (e) { return { ok: false, output: '工作区不可用：' + e.message }; }
    const timeoutMs = Math.max(2, Math.min(30, Number(args && args.timeout_sec) || 8)) * 1000;
    const projectDir = String(settings.apkProjectDir || workspace || '').trim();
    let tc = null;
    try { tc = toolchains.resolve(settings, projectDir); } catch (_) {}
    const results = await Promise.all(CHECKS.map(async ([name, label, cmd]) => [name, label, await probe(cmd, timeoutMs, tc && tc.env)]));
    for (const row of results) {
      const r = row[2];
      if (row[0] === 'dotnet' && r.ok && !r.out) { r.ok = false; r.out = '未检测到 .NET SDK'; }
      if (row[0] === 'wsl' && (!r.ok || !r.out || /wsl\.exe\s+\[Argument\]|未安装|no installed distributions/i.test(r.out))) {
        r.ok = false;
        r.out = '未安装 Linux 发行版';
      }
    }

    const rows = results.map(([name, label, r]) => line(name, label, r));
    const okNames = results.filter(x => x[2].ok).map(x => x[0]);
    const docker = results.find(x => x[0] === 'docker')[2];
    const wsl = results.find(x => x[0] === 'wsl')[2];
    let cplan = null;
    try { cplan = await container.plan(settings); } catch (e) { cplan = { use: false, reason: '容器探测失败：' + e.message }; }
    const containerLine = cplan && cplan.use
      ? '已启用（' + cplan.backend + ' · 镜像 ' + cplan.image + ' · ' + (cplan.network ? '允许联网' : '不联网') + ' · 只挂载工作区）'
      : '未启用（' + ((cplan && cplan.reason) || '未配置') + '）；当前使用工作区级沙盒：目录锁定、危险命令拦截、环境隔离';
    // 沙盒里真跑一次，把“原生可用”和“靠回落本机”分开说：
    // 只报本机可用会掩盖容器里缺解释器，模型会以为容器能跑。
    const boxLines = [];
    for (const cmd of ['python --version', 'node --version']) {
      const label = cmd.split(' ')[0];
      try {
        const r = await sandbox.run(cmd, { workspace, timeout: 20, settings, tool: 'sandbox_doctor' });
        const first = String((r && r.output) || '').split(/\r?\n/)[0];
        const mode = (r && r.mode) || '';
        if (!r || !r.ok) boxLines.push(label + ' 沙盒里跑不了（' + String((r && r.output) || '').slice(0, 120) + '）');
        else if (mode === 'host-fallback') boxLines.push(label + ' 容器里没有、靠回落本机执行（' + first + '）');
        else if (mode === 'container') boxLines.push(label + ' 容器内原生可用（' + first + '）');
        else boxLines.push(label + ' 本机执行，容器没参与（' + first + '；原因：' + String((r && r.container && r.container.reason) || '容器未启用或不可用') + '）');
      } catch (e) { boxLines.push(label + ' 检测异常：' + ((e && e.message) || e)); }
    }
    const notes = [
      '工作区：' + workspace,
      '沙盒实测：' + boxLines.join(' ｜ '),
      'Android 构建链：' + (tc
        ? 'JDK ' + (tc.jdk ? tc.jdk.home : '未找到') + ' · SDK ' + (tc.sdk ? tc.sdk.home : '未找到') + ' · Gradle ' + (tc.wrapper || '未找到')
        : '检测失败'),
      '代码执行开关：' + (settings.allowCodeExec ? '已允许' : '未允许（只能预览项目命令，不能真正执行）'),
      '目录隔离：' + (settings.sandboxIsolateEnv !== false ? '开' : '关') +
        ' · 敏感环境变量清除：' + (settings.sandboxScrubSecrets !== false ? '开' : '关') +
        ' · 联网命令拦截：' + (settings.sandboxBlockNetwork !== false ? '开' : '关'),
      '可运行运行时：' + (okNames.length ? okNames.join('、') : '未检测到'),
      '容器执行：' + containerLine,
      'WSL：' + (wsl.ok ? '已安装（' + (wsl.out || '发行版状态读取受限') + '）；它是另一个运行环境，不等同于容器隔离' : '不可用'),
    ];
    return {
      ok: true,
      output: ['沙盒执行环境检测', ...notes, '', '运行时明细：', ...rows].join('\n'),
      data: { workspace, runtimes: results.map(([name, label, r]) => ({ name, label, ok: r.ok, out: r.out })), build: tc ? { jdk: tc.jdk, sdk: tc.sdk, wrapper: tc.wrapper, warnings: tc.warnings } : null, container: cplan },
    };
  },
};
