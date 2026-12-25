'use strict';

const fs = require('fs');
const path = require('path');
const sandbox = require('../core/sandbox');
const store = require('../core/store');

const LANGS = ['node', 'python', 'pwsh', 'bash', 'ruby', 'php', 'perl', 'go', 'rust', 'java', 'c', 'cpp', 'typescript'];
const EXT = {
  node: '.js', python: '.py', pwsh: '.ps1', bash: '.sh', ruby: '.rb', php: '.php',
  perl: '.pl', go: '.go', rust: '.rs', java: '.java', c: '.c', cpp: '.cpp', typescript: '.ts',
};

function extLang(file) {
  const ext = path.extname(file).toLowerCase();
  if (['.js', '.mjs', '.cjs'].includes(ext)) return 'node';
  if (ext === '.ts' || ext === '.mts' || ext === '.cts') return 'typescript';
  if (ext === '.py') return 'python';
  if (ext === '.ps1') return 'pwsh';
  if (ext === '.sh' || ext === '.bash') return 'bash';
  if (ext === '.rb') return 'ruby';
  if (ext === '.php') return 'php';
  if (ext === '.pl' || ext === '.pm') return 'perl';
  if (ext === '.go') return 'go';
  if (ext === '.rs') return 'rust';
  if (ext === '.java') return 'java';
  if (ext === '.c') return 'c';
  if (['.cc', '.cpp', '.cxx'].includes(ext)) return 'cpp';
  return '';
}

function quote(s) {
  return '"' + String(s).replace(/"/g, '\\"') + '"';
}

function nodeRunner() {
  if (process.versions && process.versions.electron) {
    return { exe: quote(process.execPath), env: { ELECTRON_RUN_AS_NODE: '1' }, trusted: [process.execPath], label: 'Electron/Node' };
  }
  return { exe: 'node', env: {}, trusted: [], label: 'node' };
}

function localBin(root, name) {
  const p = path.join(root, 'node_modules', '.bin', process.platform === 'win32' ? name + '.cmd' : name);
  return fs.existsSync(p) ? p : '';
}

function javaClassName(code, fallback) {
  const m = String(code || '').match(/\bpublic\s+(?:final\s+)?class\s+([A-Za-z_$][\w$]*)/);
  return m ? m[1] : fallback;
}

function limitOutput(text, settings) {
  const cap = Number(settings && settings.toolOutputCap);
  return cap > 0 ? String(text).slice(0, cap) : String(text);
}

module.exports = {
  name: 'run_code',
  description: '沙盒执行单段代码或工作区脚本，支持 node/python/pwsh/bash/ruby/php/perl/go/rust/java/c/cpp/typescript；返回退出码、耗时、stderr 和真实改动文件。默认关闭，必须在设置里允许沙盒执行；编译产物放在工作区临时目录并在结束后清理。',
  parameters: {
    type: 'object',
    properties: {
      lang: { type: 'string', enum: LANGS, description: '语言；给了 path 时可省略，由扩展名识别' },
      code: { type: 'string', description: '要执行的代码；与 path 二选一' },
      path: { type: 'string', description: '可选：执行工作区内已有脚本' },
      max_seconds: { type: 'integer', description: '超时秒数，默认取设置里的代码超时' },
      args: { type: 'array', items: { type: 'string' }, description: '传给脚本的参数' },
    },
    required: [],
  },
  async run(input, ctx) {
    const settings = (ctx && ctx.settings) || store.getSettings();
    if (!settings.allowCodeExec) {
      return { ok: false, output: '代码执行工具未启用：到「设置 → 执行与媒体」勾选“允许沙盒执行项目与代码”并保存' };
    }
    const ws = sandbox.workspaceRoot((ctx && ctx.workspace) || store.workspace());
    const maxSec = Math.max(1, Number(input.max_seconds) || Number(settings.codeTimeoutSec) || 120);
    const maxArgs = Number(settings.sandboxMaxArgs);
    const args = (Array.isArray(input.args) ? input.args : []).map(String);
    const cappedArgs = maxArgs > 0 ? args.slice(0, maxArgs) : args;
    const argText = cappedArgs.length ? ' ' + cappedArgs.map(quote).join(' ') : '';

    let lang = String(input.lang || '').toLowerCase();
    let file = '';
    let code = String(input.code || '');
    let tempDir = '';
    let inlineFile = '';

    const makeTemp = () => {
      tempDir = path.join(ws, '.aicoder-sandbox', 'run-' + Date.now() + '-' + Math.random().toString(16).slice(2, 8));
      fs.mkdirSync(tempDir, { recursive: true });
      return tempDir;
    };

    try {
      if (input.path) {
        file = sandbox.resolveInside(ws, input.path, '脚本');
        if (!fs.existsSync(file) || !fs.statSync(file).isFile()) return { ok: false, output: '脚本不存在：' + input.path };
        lang = lang || extLang(file);
        if (!lang) return { ok: false, output: '无法从扩展名判断语言，请传 lang' };
      } else {
        if (!code) return { ok: false, output: '需要 code 或 path' };
        const maxKb = Number(settings.sandboxMaxCodeKb);
        if (maxKb > 0 && code.length > maxKb * 1024) return { ok: false, output: 'code 超过设置的内联代码上限（' + maxKb + ' KB）' };
        if (!lang) return { ok: false, output: '内联代码必须传 lang' };
        if (!LANGS.includes(lang)) return { ok: false, output: 'lang 只支持 ' + LANGS.join('/') };
        // 会按脚本所在目录解析依赖的语言，片段直接落在工作区根：require('./src/x')、import 同目录数据文件
        // 都按用户看到的工程结构解析，而不是落到 .aicoder-sandbox 的临时子目录里。
        // 编译型语言（java/go/rust/c/cpp）仍放临时目录，避免产物污染工程。
        const resolveFromRoot = lang === 'node' || lang === 'python' || lang === 'typescript';
        if (resolveFromRoot) {
          const stamp = Date.now().toString(36) + '-' + Math.random().toString(36).slice(2, 6);
          inlineFile = path.join(ws, '.aicoder-inline-' + stamp + (EXT[lang] || '.txt'));
          file = inlineFile;
        } else {
          const dir = makeTemp();
          const base = lang === 'java' ? javaClassName(code, 'Main') : 'snippet';
          file = path.join(dir, base + (EXT[lang] || '.txt'));
        }
        fs.writeFileSync(file, code, 'utf8');
      }
      if (!LANGS.includes(lang)) return { ok: false, output: 'lang 只支持 ' + LANGS.join('/') };

      let command = '';
      let env = {};
      let trusted = [];
      let compileNote = '';
      const node = nodeRunner();

      if (lang === 'node') {
        command = node.exe + ' ' + quote(file) + argText;
        env = node.env;
        trusted = node.trusted;
      } else if (lang === 'typescript') {
        const tsx = localBin(ws, 'tsx');
        if (tsx) {
          command = quote(tsx) + ' ' + quote(file) + argText;
        } else {
          const tsc = localBin(ws, 'tsc');
          if (!tsc) return { ok: false, output: 'TypeScript 需要工作区本地 node_modules 里有 tsx 或 tsc；沙盒不会自动联网安装。' };
          const dir = tempDir || makeTemp();
          const out = path.join(dir, 'ts-out');
          const compile = quote(tsc) + ' ' + quote(file) + ' --outDir ' + quote(out) + ' --module commonjs --target es2020 --skipLibCheck';
          const c = await sandbox.run(compile, { workspace: ws, cwd: '.', timeout: maxSec, settings, tool: 'run_code:ts-compile', trustedPaths: [tsc] });
          if (!c.ok) return { ok: false, output: 'TypeScript 编译失败（退出码 ' + c.code + '）\n' + limitOutput(c.output, settings) };
          compileNote = 'TypeScript 编译通过';
          const js = path.join(out, path.basename(file).replace(/\.(ts|mts|cts)$/i, '.js'));
          command = node.exe + ' ' + quote(js) + argText;
          env = node.env;
          trusted = node.trusted;
        }
      } else if (lang === 'python') {
        // 随程序带的是嵌入式 python，它的导入路径被 python312._pth 钉死，连脚本所在目录都不在里面，
        // 环境变量也管不动它。所以这里用一段引导代码把工作区根塞进导入路径，再按原样执行用户脚本，
        // 保证 import 同目录模块、require 风格的相对引用都能用。
        const extraArgs = cappedArgs.map(a => "'" + String(a).replace(/\\/g, '\\\\').replace(/'/g, "\\'") + "'").join(', ');
        const boot = [
          'import sys',
          "sys.path.insert(0, r'" + ws + "')",
          "p = r'" + file + "'",
          'sys.argv = [p' + (extraArgs ? ', ' + extraArgs : '') + ']',
          "g = {'__name__': '__main__', '__file__': p}",
          "exec(compile(open(p, 'rb').read(), p, 'exec'), g)",
        ].join('; ');
        command = 'python -c ' + quote(boot);
        env = { PYTHONIOENCODING: 'utf-8', PYTHONUNBUFFERED: '1' };
      } else if (lang === 'pwsh') {
        command = 'pwsh -NoProfile -NonInteractive -File ' + quote(file) + argText;
      } else if (lang === 'bash') {
        command = 'bash ' + quote(file) + argText;
      } else if (lang === 'ruby') {
        command = 'ruby ' + quote(file) + argText;
      } else if (lang === 'php') {
        command = 'php ' + quote(file) + argText;
      } else if (lang === 'perl') {
        command = 'perl ' + quote(file) + argText;
      } else if (lang === 'go') {
        command = 'go run ' + quote(file) + argText;
      } else if (lang === 'java') {
        command = 'java ' + quote(file) + argText;
      } else if (lang === 'rust') {
        const dir = tempDir || makeTemp();
        const exe = path.join(dir, process.platform === 'win32' ? 'snippet.exe' : 'snippet');
        const build = 'rustc ' + quote(file) + ' -O -o ' + quote(exe);
        const c = await sandbox.run(build, { workspace: ws, cwd: '.', timeout: maxSec, settings, tool: 'run_code:rustc' });
        if (!c.ok) return { ok: false, output: 'Rust 编译失败（退出码 ' + c.code + '）\n' + limitOutput(c.output, settings) };
        compileNote = 'Rust 编译通过';
        command = quote(exe) + argText;
      } else if (lang === 'c' || lang === 'cpp') {
        const dir = tempDir || makeTemp();
        const exe = path.join(dir, process.platform === 'win32' ? 'snippet.exe' : 'snippet');
        const cc = lang === 'c' ? 'gcc' : 'g++';
        const build = cc + ' ' + quote(file) + ' -O2 -o ' + quote(exe);
        const c = await sandbox.run(build, { workspace: ws, cwd: '.', timeout: maxSec, settings, tool: 'run_code:' + cc });
        if (!c.ok) return { ok: false, output: lang.toUpperCase() + ' 编译失败（退出码 ' + c.code + '，请确认 ' + cc + ' 已安装）\n' + limitOutput(c.output, settings) };
        compileNote = lang.toUpperCase() + ' 编译通过';
        command = quote(exe) + argText;
      } else {
        return { ok: false, output: '暂不支持该语言：' + lang };
      }

      let r = await sandbox.run(command, {
        workspace: ws,
        cwd: '.',
        timeout: maxSec,
        settings,
        tool: 'run_code:' + lang,
        env,
        trustedPaths: trusted,
      });
      // Windows 常同时有 python 和 py；只有解释器不存在时才回退，避免吞掉真实运行错误。
      if (lang === 'python' && !r.ok && /(?:not recognized|ENOENT|找不到|不是内部或外部命令)/i.test((r.stderr || '') + (r.error || ''))) {
        r = await sandbox.run('py -3 ' + quote(file) + argText, { workspace: ws, cwd: '.', timeout: maxSec, settings, tool: 'run_code:python-py' });
      }
      if (r.error) return { ok: false, output: '沙盒拒绝执行：' + r.error };
      const body = (r.output || '(没有输出)').trim();
      const head = [
        (compileNote ? compileNote + '；' : '') + '退出码 ' + r.code + (r.timedOut ? '（超时 ' + maxSec + 's，进程树已终止）' : ''),
        '耗时 ' + (r.durationMs / 1000).toFixed(1) + 's',
        r.changed && r.changed.length ? '改动：' + r.changed.slice(0, 25).map(x => x.change + ' ' + x.path).join('；') : '改动：无',
      ].join('\n');
      const relInline = inlineFile ? path.relative(ws, inlineFile).split(path.sep).join('/') : '';
      const changed = (r.changed || []).filter(x => (x && x.path ? x.path : x) !== relInline);
      return { ok: !!r.ok, output: limitOutput(head + '\n' + body, settings), code: r.code, durationMs: r.durationMs, changed };
    } catch (e) {
      return { ok: false, output: e.message };
    } finally {
      if (inlineFile) {
        try { fs.rmSync(inlineFile, { force: true }); } catch (_) {}
      }
      if (tempDir) {
        try { fs.rmSync(tempDir, { recursive: true, force: true, maxRetries: 3 }); } catch (_) {}
      }
    }
  },
};

module.exports.LANGS = LANGS;
module.exports.extLang = extLang;
