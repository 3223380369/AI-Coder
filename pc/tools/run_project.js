'use strict';

const fs = require('fs');
const path = require('path');
const sandbox = require('../core/sandbox');
const store = require('../core/store');

const TASKS = ['test', 'build', 'lint', 'typecheck', 'run', 'start', 'install', 'custom'];

function exists(root, rel) {
  try { return fs.existsSync(path.join(root, rel)); } catch (_) { return false; }
}

function readJson(file) {
  try { return JSON.parse(fs.readFileSync(file, 'utf8')); } catch (_) { return null; }
}

function npmBin(root, name) {
  const p = path.join(root, 'node_modules', '.bin', process.platform === 'win32' ? name + '.cmd' : name);
  return fs.existsSync(p) ? p : '';
}

function packagePick(root, task, script) {
  const pkg = readJson(path.join(root, 'package.json')) || {};
  const scripts = pkg.scripts || {};
  let pm = 'npm';
  if (exists(root, 'pnpm-lock.yaml')) pm = 'pnpm';
  else if (exists(root, 'yarn.lock')) pm = 'yarn';
  else if (exists(root, 'bun.lockb') || exists(root, 'bun.lock')) pm = 'bun';
  const chosen = String(script || '').trim();
  if (chosen) return { stack: 'Node/' + pm, command: pm + ' run ' + chosen, reason: '显式 script=' + chosen };
  const order = task === 'build' ? ['build'] : task === 'lint' ? ['lint'] : task === 'typecheck' ? ['typecheck', 'type-check', 'tsc'] : task === 'test' ? ['test'] : ['dev', 'start', 'serve'];
  for (const k of order) {
    if (scripts[k]) {
      if (k === 'tsc') return { stack: 'Node/' + pm, command: pm + ' run tsc', reason: 'package.json scripts.tsc' };
      return { stack: 'Node/' + pm, command: pm + ' run ' + k, reason: 'package.json scripts.' + k };
    }
  }
  if (task === 'typecheck' && exists(root, 'tsconfig.json')) {
    const tsc = npmBin(root, 'tsc');
    if (tsc) return { stack: 'TypeScript', command: '"' + tsc + '" --noEmit', reason: '本地 node_modules/.bin/tsc' };
  }
  if (task === 'lint') {
    const eslint = npmBin(root, 'eslint');
    if (eslint) return { stack: 'ESLint', command: '"' + eslint + '" .', reason: '本地 node_modules/.bin/eslint' };
  }
  if (task === 'test') {
    const vitest = npmBin(root, 'vitest');
    const jest = npmBin(root, 'jest');
    if (vitest) return { stack: 'Vitest', command: '"' + vitest + '" run', reason: '本地 node_modules/.bin/vitest' };
    if (jest) return { stack: 'Jest', command: '"' + jest + '" --runInBand', reason: '本地 node_modules/.bin/jest' };
  }
  if (task === 'install') {
    if (pm === 'pnpm') return { stack: 'Node/pnpm', command: 'pnpm install', reason: 'pnpm-lock.yaml' };
    if (pm === 'yarn') return { stack: 'Node/yarn', command: 'yarn install', reason: 'yarn.lock' };
    if (pm === 'bun') return { stack: 'Node/bun', command: 'bun install', reason: 'bun.lock' };
    return { stack: 'Node/npm', command: exists(root, 'package-lock.json') ? 'npm ci' : 'npm install', reason: 'package-lock.json' };
  }
  return null;
}

function pythonBin(root) {
  if (process.platform === 'win32' && exists(root, '.venv/Scripts/python.exe')) return '".venv\\Scripts\\python.exe"';
  if (exists(root, '.venv/bin/python')) return '".venv/bin/python"';
  if (exists(root, 'venv/Scripts/python.exe')) return '"venv\\Scripts\\python.exe"';
  return 'python';
}

function pythonPick(root, task) {
  const py = pythonBin(root);
  const pyproject = exists(root, 'pyproject.toml');
  const pytest = pyproject || exists(root, 'pytest.ini') || exists(root, 'setup.cfg') || exists(root, 'tests');
  if (task === 'test') {
    if (!pytest) return null;
    return { stack: 'Python/pytest', command: py + ' -m pytest', reason: 'pytest 配置或 tests 目录' };
  }
  if (task === 'lint') {
    if (exists(root, '.ruff.toml') || exists(root, 'ruff.toml') || (pyproject && fs.readFileSync(path.join(root, 'pyproject.toml'), 'utf8').includes('[tool.ruff'))) {
      return { stack: 'Python/ruff', command: py + ' -m ruff check .', reason: 'ruff 配置' };
    }
    return null;
  }
  if (task === 'typecheck') {
    if (exists(root, 'mypy.ini') || (pyproject && fs.readFileSync(path.join(root, 'pyproject.toml'), 'utf8').includes('[tool.mypy'))) {
      return { stack: 'Python/mypy', command: py + ' -m mypy .', reason: 'mypy 配置' };
    }
    return null;
  }
  if (task === 'build') {
    if (exists(root, 'setup.py') || pyproject) return { stack: 'Python/build', command: py + ' -m build', reason: 'setup.py 或 pyproject.toml' };
    return null;
  }
  if (task === 'run' || task === 'start') {
    for (const f of ['main.py', 'app.py', 'manage.py']) if (exists(root, f)) return { stack: 'Python', command: py + ' ' + f, reason: f };
    return null;
  }
  if (task === 'install') {
    if (exists(root, 'requirements.txt')) return { stack: 'Python/pip', command: py + ' -m pip install -r requirements.txt', reason: 'requirements.txt' };
    if (pyproject) return { stack: 'Python/pip', command: py + ' -m pip install -e .', reason: 'pyproject.toml' };
    return null;
  }
  return null;
}

function detect(root, task, args) {
  const explicit = String(args.command || '').trim();
  if (explicit) return { stack: '自定义', command: explicit, reason: '使用传入 command' };
  const script = String(args.script || '').trim();
  if (task === 'custom' && !explicit) return null;

  if (exists(root, 'package.json')) {
    const r = packagePick(root, task, script);
    if (r) return r;
  }

  if (exists(root, 'Cargo.toml')) {
    const map = {
      test: ['cargo test', 'Cargo.toml'],
      build: ['cargo build', 'Cargo.toml'],
      lint: ['cargo clippy --all-targets --all-features -- -D warnings', 'Cargo.toml'],
      typecheck: ['cargo check --all-targets', 'Cargo.toml'],
      run: ['cargo run', 'Cargo.toml'],
      install: ['cargo fetch', 'Cargo.toml'],
    };
    if (map[task]) return { stack: 'Rust', command: map[task][0], reason: map[task][1] };
  }

  if (exists(root, 'go.mod')) {
    const map = {
      test: ['go test ./...', 'go.mod'],
      build: ['go build ./...', 'go.mod'],
      lint: ['go vet ./...', 'go.mod'],
      run: ['go run .', 'go.mod'],
      install: ['go mod download', 'go.mod'],
    };
    if (map[task]) return { stack: 'Go', command: map[task][0], reason: map[task][1] };
  }

  if (exists(root, 'pom.xml')) {
    const map = { test: ['mvn test', 'pom.xml'], build: ['mvn -q -DskipTests package', 'pom.xml'], lint: ['mvn -q verify', 'pom.xml'], run: ['mvn -q exec:java', 'pom.xml'] };
    if (map[task]) return { stack: 'Java/Maven', command: map[task][0], reason: map[task][1] };
  }
  if (exists(root, 'gradlew.bat') || exists(root, 'gradlew')) {
    const gw = exists(root, 'gradlew.bat') ? 'gradlew.bat' : './gradlew';
    const map = { test: [gw + ' test', 'Gradle Wrapper'], build: [gw + ' build', 'Gradle Wrapper'], lint: [gw + ' lint', 'Gradle Wrapper'], run: [gw + ' run', 'Gradle Wrapper'] };
    if (map[task]) return { stack: 'Java/Gradle', command: map[task][0], reason: map[task][1] };
  }

  const py = pythonPick(root, task);
  if (py) return py;

  if (exists(root, 'Gemfile')) {
    const map = { test: ['bundle exec rspec', 'Gemfile'], lint: ['bundle exec rubocop', 'Gemfile'], run: ['bundle exec ruby app.rb', 'Gemfile'], install: ['bundle install', 'Gemfile'] };
    if (map[task]) return { stack: 'Ruby', command: map[task][0], reason: map[task][1] };
  }
  if (exists(root, 'Rakefile')) {
    const map = { test: ['rake test', 'Rakefile'], build: ['rake build', 'Rakefile'] };
    if (map[task]) return { stack: 'Ruby/Rake', command: map[task][0], reason: map[task][1] };
  }

  if (exists(root, 'composer.json')) {
    const pkg = readJson(path.join(root, 'composer.json')) || {};
    const scripts = pkg.scripts || {};
    if (task === 'test' && scripts.test) return { stack: 'PHP/Composer', command: 'composer test', reason: 'composer scripts.test' };
    if (task === 'lint' && scripts.lint) return { stack: 'PHP/Composer', command: 'composer lint', reason: 'composer scripts.lint' };
    if (task === 'test' && exists(root, 'vendor/bin/phpunit')) return { stack: 'PHP/PHPUnit', command: 'vendor\\bin\\phpunit', reason: 'vendor/bin/phpunit' };
    if (task === 'install') return { stack: 'PHP/Composer', command: 'composer install', reason: 'composer.json' };
  }

  if (exists(root, 'Makefile') || exists(root, 'makefile')) {
    const map = { test: ['make test', 'Makefile'], build: ['make', 'Makefile'], lint: ['make lint', 'Makefile'], run: ['make run', 'Makefile'], install: ['make install', 'Makefile'] };
    if (map[task]) return { stack: 'Make', command: map[task][0], reason: map[task][1] };
  }

  if (exists(root, 'CMakeLists.txt')) {
    if (task === 'build') {
      return exists(root, 'build') ? { stack: 'CMake', command: 'cmake --build build', reason: '已有 build 目录' } : { stack: 'CMake', command: 'cmake -S . -B build && cmake --build build', reason: 'CMakeLists.txt' };
    }
    if (task === 'test') return { stack: 'CMake/CTest', command: 'ctest --test-dir build --output-on-failure', reason: 'CMakeLists.txt' };
  }

  if (exists(root, '*.sln') || (() => { try { return fs.readdirSync(root).some(f => f.endsWith('.sln') || f.endsWith('.csproj')); } catch (_) { return false; } })()) {
    const map = { test: ['dotnet test', '.sln/.csproj'], build: ['dotnet build', '.sln/.csproj'], lint: ['dotnet format --verify-no-changes', '.sln/.csproj'], run: ['dotnet run', '.sln/.csproj'] };
    if (map[task]) return { stack: '.NET', command: map[task][0], reason: map[task][1] };
  }

  return null;
}

module.exports = {
  name: 'run_project',
  description: '沙盒执行真实项目任务：自动识别 npm/pnpm/yarn/bun、pytest、Cargo、Go、Maven、Gradle、.NET、Ruby、PHP、Make、CMake，运行 test/build/lint/typecheck/run/install，返回退出码、耗时、stdout/stderr 和本任务真实改动的文件。需要设置里允许代码执行；不是口头“应该能跑”。',
  parameters: {
    type: 'object',
    properties: {
      task: { type: 'string', enum: TASKS, description: '要执行的项目任务，默认 test' },
      cwd: { type: 'string', description: '相对工作区的子目录，默认工作区根目录' },
      script: { type: 'string', description: '可选，Node 项目的 script 名，如 lint、build、e2e' },
      command: { type: 'string', description: '可选，显式命令；task=custom 时必须提供' },
      preview: { type: 'boolean', description: '只识别将要执行的命令，不真正运行' },
      timeout_sec: { type: 'integer', description: '超时秒数，默认取设置里的测试/构建超时' },
    },
    required: [],
  },
  async run(args, ctx) {
    const settings = (ctx && ctx.settings) || store.getSettings();
    const workspace = (ctx && ctx.workspace) || store.workspace();
    let root;
    try {
      root = sandbox.workspaceRoot(workspace);
      root = sandbox.resolveInside(root, String(args.cwd || '.'), 'cwd');
    } catch (e) {
      return { ok: false, output: e.message };
    }
    const task = String(args.task || 'test').toLowerCase();
    if (!TASKS.includes(task)) return { ok: false, output: 'task 只支持 ' + TASKS.join('/') };
    let picked;
    try {
      picked = detect(root, task, args || {});
    } catch (e) {
      return { ok: false, output: '项目识别失败：' + e.message };
    }
    if (!picked) {
      const all = ['test', 'build', 'lint', 'typecheck', 'run', 'install'].map(t => [t, detect(root, t, {})]).filter(x => x[1]);
      return {
        ok: false,
        output: '未识别到「' + task + '」命令。可显式传 command，或在工作区放 package.json / pyproject.toml / Cargo.toml / go.mod / pom.xml / gradlew / CMakeLists.txt 等清单。' +
          (all.length ? '\n已识别到的其他任务：' + all.map(x => x[0] + ' → ' + x[1].command).join('；') : ''),
      };
    }
    if (args.preview === true) {
      return { ok: true, output: '工作区：' + root + '\n技术栈：' + picked.stack + '\n命令：' + picked.command + '\n依据：' + picked.reason + '\n（preview=true，仅识别，未执行；不受代码执行开关影响）', command: picked.command, stack: picked.stack };
    }
    if (!settings.allowCodeExec) {
      return { ok: false, output: '沙盒执行未启用：到「设置 → 工具与动态参数」勾选“允许沙盒执行项目与代码”，保存后再运行。', command: picked.command, stack: picked.stack };
    }

    const timeout = Math.max(10, Number(args.timeout_sec) || Number(settings.testTimeoutSec) || 900);
    const r = await sandbox.run(picked.command, {
      workspace: root,
      cwd: '.',
      timeout,
      settings,
      tool: 'run_project:' + task,
    });
    if (r.error) return { ok: false, output: '沙盒拒绝执行：' + r.error, command: picked.command, code: r.code };
    const body = (r.output || '(没有输出)').trim();
    const lines = [
      '技术栈：' + picked.stack,
      '命令：' + picked.command + '（' + picked.reason + '）',
      '退出码：' + r.code + (r.timedOut ? '（超时 ' + timeout + 's，进程树已终止）' : ''),
      '耗时：' + (r.durationMs / 1000).toFixed(1) + 's',
    ];
    if (r.truncated) lines.push('输出：已按设置的工具输出上限截断');
    if (r.changed && r.changed.length) {
      lines.push('改动文件：' + r.changed.slice(0, 40).map(x => x.change + ' ' + x.path).join('；') + (r.changed.length > 40 ? ' …共 ' + r.changed.length + ' 个' : ''));
    } else {
      lines.push('改动文件：无');
    }
    lines.push('', body);
    return { ok: !!r.ok, output: lines.join('\n'), command: picked.command, code: r.code, durationMs: r.durationMs, changed: r.changed || [] };
  },
};

module.exports.detect = detect;
module.exports.TASKS = TASKS;
