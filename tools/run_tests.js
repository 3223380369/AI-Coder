'use strict';

const fs = require('fs');
const path = require('path');
const runner = require('../core/runner');
const store = require('../core/store');

function pickCommand(root, settings, args) {
  const explicit = String(args.command || '').trim();
  if (explicit) return { command: explicit, reason: '使用传入 command' };
  const script = String(args.script || '').trim();
  const pkgPath = path.join(root, 'package.json');
  if (fs.existsSync(pkgPath)) {
    let pkg = {};
    try { pkg = JSON.parse(fs.readFileSync(pkgPath, 'utf8')); } catch (_) {}
    const scripts = pkg.scripts || {};
    let pm = 'npm';
    if (fs.existsSync(path.join(root, 'pnpm-lock.yaml'))) pm = 'pnpm';
    else if (fs.existsSync(path.join(root, 'yarn.lock'))) pm = 'yarn';
    if (script) return { command: pm + ' run ' + script, reason: 'package.json 指定 script=' + script };
    const kind = String(args.kind || 'test').toLowerCase();
    if (kind === 'build' && scripts.build) return { command: pm + ' run build', reason: 'package.json scripts.build' };
    if (kind === 'typecheck' && scripts.typecheck) return { command: pm + ' run typecheck', reason: 'package.json scripts.typecheck' };
    if (scripts.test) return { command: pm + ' test', reason: 'package.json scripts.test' };
    if (scripts.build) return { command: pm + ' run build', reason: 'package.json 没有 test，回退 scripts.build' };
  }
  if (fs.existsSync(path.join(root, 'Cargo.toml'))) return { command: 'cargo test', reason: 'Cargo.toml' };
  if (fs.existsSync(path.join(root, 'go.mod'))) return { command: 'go test ./...', reason: 'go.mod' };
  if (fs.existsSync(path.join(root, 'pom.xml'))) return { command: 'mvn test', reason: 'pom.xml' };
  if (fs.existsSync(path.join(root, 'gradlew.bat'))) return { command: 'gradlew.bat test', reason: 'gradlew.bat' };
  if (fs.existsSync(path.join(root, 'gradlew'))) return { command: 'gradlew test', reason: 'gradlew' };
  if (fs.existsSync(path.join(root, 'pyproject.toml')) || fs.existsSync(path.join(root, 'pytest.ini')) || fs.existsSync(path.join(root, 'tests'))) {
    return { command: 'python -m pytest', reason: 'Python/pytest 项目' };
  }
  return null;
}

module.exports = {
  name: 'run_tests',
  description: '自动识别并运行项目的测试或构建命令（package.json / pytest / cargo / go / maven / gradle），返回退出码和截断日志；用于改完代码后真实验证，不是让模型口头说“应该能跑”。',
  parameters: {
    type: 'object',
    properties: {
      command: { type: 'string', description: '可选，显式命令；不填则自动识别' },
      script: { type: 'string', description: '可选，npm/pnpm/yarn 的 script 名，如 test、lint' },
      kind: { type: 'string', description: 'test / build / typecheck，默认 test' },
      cwd: { type: 'string', description: '可选，相对工作区的子目录' },
      timeout_sec: { type: 'integer', description: '可选，覆盖设置里的测试/构建超时' },
    },
    required: [],
  },
  async run(args, ctx) {
    const ws = ctx.workspace || store.workspace();
    const settings = ctx.settings || store.getSettings();
    const root = path.resolve(ws, String(args.cwd || '.'));
    if (root !== path.resolve(ws) && !root.startsWith(path.resolve(ws) + path.sep)) return { ok: false, output: 'cwd 必须位于工作区内' };
    const picked = pickCommand(root, settings, args);
    if (!picked) return { ok: false, output: '没有识别到测试/构建命令。请提供 command，或在工作区放 package.json/pyproject.toml 等清单。' };
    const seconds = Math.max(10, Number(args.timeout_sec) || Number(settings.testTimeoutSec) || 900);
    const r = await runner.runCommand(picked.command, root, seconds * 1000, { agent: true });
    const capRaw = Number(settings.toolOutputCap);
    const cap = capRaw > 0 ? capRaw : Number.MAX_SAFE_INTEGER;
    const output = ('命令：' + picked.command + '（' + picked.reason + '）\n退出码：' + r.code + '\n\n' + (r.output || '(没有输出)')).slice(0, cap);
    return { ok: !!r.ok, output, command: picked.command, code: r.code };
  },
};
