'use strict';

/**
 * 项目/代码执行沙盒（工作区级隔离，不是操作系统级虚拟机）。
 *
 * 做四件事：
 * 1. 把 cwd、脚本路径和命令里的绝对路径锁在工作区内，拒绝向上跳出工作区；
 * 2. 过滤系统级破坏命令，并按设置拦截常见联网命令；
 * 3. 默认给每次执行独立的 HOME/TEMP/缓存目录，避免污染用户配置；
 * 4. 回收退出码、stdout/stderr、耗时和真实改动文件，并写本地审计日志。
 *
 * 它不能替代 Windows 防火墙、容器或低权限账户；设置页和 README 都按这个口径说明。
 */

const fs = require('fs');
const os = require('os');
const path = require('path');
const crypto = require('crypto');
const { spawn } = require('child_process');
const winproc = require('./winproc');
const container = require('./container');
const store = require('./store');
const resources = require('./resources');
const text = require('./text');

const SKIP_DIRS = new Set([
  'node_modules', '.git', '.svn', '.hg', 'dist', 'build', 'out', 'coverage',
  '__pycache__', '.cache', '.next', '.nuxt', '.output', 'target', 'vendor',
  '.venv', 'venv', '.idea', '.gradle', '.mvn', '.aicoder-sandbox',
]);

const DANGEROUS = [
  /\bformat(\.com)?\s+[a-z]:/i, /\bdiskpart\b/i, /\bbcdedit\b/i, /\bvssadmin\b/i,
  /\bshutdown\b/i, /\brestart-computer\b/i, /\breg\s+(add|delete|import)\b/i,
  /\b(sc|net)\s+(delete|stop|config)\b/i, /\bwmic\s+.*\bdelete\b/i,
  /\b(cipher\s+\/w|takeown\s+\/f|icacls\s+[a-z]:\\\s+\/reset)\b/i,
  /\b(del|erase)\s+\/[sq]\s+[a-z]:\\/i, /\b(rmdir|rd)\s+\/[sq]\s+[a-z]:\\/i,
  /\brm\s+-rf\s+\/(\s|$)/i, /\bRemove-Item\b[\s\S]*-Recurse[\s\S]*[a-z]:\\/i,
  /\b(?:runas|psexec|schtasks\s+\/create|wsl\.exe\s+-u\s+root)\b/i,
];

const SECRET_ENV = /(?:KEY|TOKEN|SECRET|PASSWORD|PASSWD|CREDENTIAL|AUTH|PRIVATE|COOKIE|SESSION)/i;

// curl / wget 只在真要联网时才需要点头：查版本、看帮助都是本地自检，不该弹窗。
// 例如 `curl --version | head -1 && git --version && jq --version` 这种探测命令，
// 一弹确认就把整轮堵在那儿，用户还以为卡死了。
const HTTP_FETCH = [/\bcurl(?:\.exe)?\b/i, /\bwget(?:\.exe)?\b/i];
const NETWORK = [
  /\bInvoke-WebRequest\b/i,
  /\bInvoke-RestMethod\b/i,
  /\bgit\s+(?:clone|fetch|pull|ls-remote|push)\b/i,
  /\b(?:npm|pnpm|yarn)\s+(?:install|add|update|publish|login|ci)\b/i,
  /\b(?:pip|pip3|python|python3)\s+(?:-m\s+)?(?:pip\s+)?(?:install|download)\b/i,
  /\b(?:go|cargo)\s+(?:get|install|fetch|publish|mod\s+download)\b/i,
  /\bbundle\s+install\b/i,
  /\bcomposer\s+(?:install|require|update)\b/i,
];

// 只做本地自检的下载器调用：只带版本/帮助参数，没有地址。
function onlyLocalProbe(cmd) {
  const re = /\b(curl|wget)(?:\.exe)?\b([^|;&\n]*)/gi;
  let m;
  let saw = false;
  while ((m = re.exec(cmd))) {
    saw = true;
    const rest = String(m[2] || '').trim();
    if (!rest) return false;                       // 光写 curl，行为不确定，按联网处理
    const localOnly = /^(?:-{1,2}(?:version|help|manual)\b|-V\b)/i.test(rest) && !/https?:\/\//i.test(rest);
    if (!localOnly) return false;
  }
  return saw;
}

function norm(p) {
  return process.platform === 'win32' ? String(p).toLowerCase() : String(p);
}

function isInside(root, target) {
  const r = norm(path.resolve(root));
  const t = norm(path.resolve(target));
  return t === r || t.startsWith(r + path.sep);
}

function workspaceRoot(workspace) {
  const root = path.resolve(workspace || '.');
  try {
    return fs.realpathSync(root);
  } catch (_) {
    if (!fs.existsSync(root)) throw new Error('工作区不存在：' + root);
    return root;
  }
}

function resolveInside(root, p, label) {
  const full = path.resolve(root, String(p == null ? '.' : p));
  if (!isInside(root, full)) throw new Error((label || '路径') + '必须位于工作区内：' + p);
  let real = full;
  try { real = fs.realpathSync(full); } catch (_) {}
  if (!isInside(root, real)) throw new Error((label || '路径') + '不能通过符号链接跳出工作区：' + p);
  return full;
}

function maxCommandChars(settings) {
  const n = Number(settings && settings.sandboxCommandMaxChars);
  return n > 0 ? n : 0;
}

function outputCap(settings, override) {
  const n = Number(override != null ? override : (settings && settings.toolOutputCap));
  return n > 0 ? n : 0;
}

function guard(command, root, settings, opts) {
  const cmd = String(command || '').trim();
  if (!cmd) return { ok: false, error: '命令为空' };
  const maxChars = maxCommandChars(settings);
  if (maxChars && cmd.length > maxChars) return { ok: false, error: '命令超过设置的长度上限（' + maxChars + ' 字符）' };
  for (const re of DANGEROUS) {
    if (re.test(cmd)) return { ok: false, error: '命中系统级危险命令拦截：' + cmd.slice(0, 100) };
  }
  const rootResolved = path.resolve(root);
  const trusted = new Set(((opts && opts.trustedPaths) || []).map(norm));
  // 同时处理正斜杠、反斜杠和 UNC 路径；lookbehind 避免把 https:// 里的 s:// 当成盘符。
  const abs = [];
  const absRe = /(?<![A-Za-z0-9])"([A-Za-z]:[\\/][^"]*)"|(?<![A-Za-z0-9])([A-Za-z]:[\\/][^\s"'|&<>]+)|"\\\\([^"]+)"|\\\\([^\s"'|&<>]+)/g;
  for (const m of cmd.matchAll(absRe)) abs.push(m[1] || m[2] || m[3] || m[4]);
  for (const raw of abs) {
    const clean = String(raw || '').replace(/[),;]+$/, '');
    if (!clean) continue;
    if (!isInside(rootResolved, clean) && !trusted.has(norm(clean))) {
      return { ok: false, error: '命令中的绝对路径越出工作区：' + clean };
    }
  }
  if (/(^|[\s"'])\.\.(?=$|[\s"'&|\\/])/.test(cmd)) {
    return { ok: false, error: '命令不能使用 .. 跳出工作区' };
  }
  if (settings && settings.sandboxBlockNetwork !== false) {
    const httpHit = HTTP_FETCH.some(re => re.test(cmd)) && !onlyLocalProbe(cmd);
    const otherHit = NETWORK.find(re => re.test(cmd));
    if (httpHit || otherHit) {
      // 三态：先问用户 / 直接拦死 / 放行。默认先问，避免“一放开就全放开”。
      const askFirst = settings.sandboxNetworkAsk !== false;
      const approved = !!(opts && opts.networkApproved);
      if (askFirst && !approved) {
        return {
          ok: false,
          needsNetworkApproval: true,
          networkCommand: cmd,
          error: '这条命令要联网下载或安装东西，需要你先确认',
        };
      }
      if (!askFirst) {
        return { ok: false, error: '沙盒已拦截联网/安装命令；确需联网请在设置里关闭“拦截常见联网命令”。命中：' + cmd.slice(0, 100) };
      }
    }
  }
  return { ok: true, command: cmd };
}

function scrubSecrets(env) {
  for (const k of Object.keys(env)) {
    if (SECRET_ENV.test(k)) delete env[k];
  }
  return env;
}

function isolatedEnv(workspace, settings) {
  const base = Object.assign({}, process.env);
  const nodeDir = resources.nodeBinDir(settings);
  if (nodeDir) base.PATH = nodeDir + path.delimiter + (base.PATH || base.Path || '');
  // 已经补齐到本机、登记过的语言运行时（python 等）也要能被沙盒里的命令找到。
  try {
    const extra = require('./runtimes').binDirs(settings, process.platform === 'win32' ? 'win' : 'linux').map(x => x.path).filter(Boolean);
    if (extra.length) base.PATH = extra.join(path.delimiter) + path.delimiter + (base.PATH || '');
  } catch (_) {}
  if (!settings || settings.sandboxIsolateEnv === false) {
    // 即使不隔离目录，也默认不把 API Key/Token/密码带进子进程。
    return settings && settings.sandboxScrubSecrets === false ? base : scrubSecrets(base);
  }
  const keep = [
    'PATH', 'Path', 'PATHEXT', 'SystemRoot', 'SYSTEMROOT', 'windir', 'WINDIR',
    'ComSpec', 'COMSPEC', 'OS', 'PROCESSOR_ARCHITECTURE', 'NUMBER_OF_PROCESSORS',
    'PROGRAMFILES', 'ProgramFiles', 'PROGRAMFILES(X86)', 'ProgramFiles(x86)',
    'PROGRAMW6432', 'ProgramW6432', 'PROGRAMDATA', 'ProgramData',
    'LANG', 'LC_ALL', 'TZ',
  ];
  const env = {};
  for (const k of keep) if (base[k] != null) env[k] = base[k];

  const hash = crypto.createHash('sha1').update(path.resolve(workspace)).digest('hex').slice(0, 10);
  const cache = path.join(os.tmpdir(), 'aicoder-sandbox-cache', hash);
  const home = fs.mkdtempSync(path.join(os.tmpdir(), 'aicoder-sandbox-home-'));
  const temp = path.join(home, 'Temp');
  const appData = path.join(home, 'AppData', 'Roaming');
  const localAppData = path.join(home, 'AppData', 'Local');
  for (const d of [cache, temp, appData, localAppData]) fs.mkdirSync(d, { recursive: true });

  env.HOME = home;
  env.USERPROFILE = home;
  env.APPDATA = appData;
  env.LOCALAPPDATA = localAppData;
  env.TEMP = temp;
  env.TMP = temp;
  env.TMPDIR = temp;
  env.XDG_CONFIG_HOME = path.join(home, '.config');
  env.XDG_CACHE_HOME = path.join(home, '.cache');
  env.npm_config_cache = path.join(cache, 'npm');
  env.NPM_CONFIG_CACHE = env.npm_config_cache;
  env.YARN_CACHE_FOLDER = path.join(cache, 'yarn');
  env.PIP_CACHE_DIR = path.join(cache, 'pip');
  env.CI = '1';
  env.NO_COLOR = '1';
  env.FORCE_COLOR = '0';
  env.PYTHONUNBUFFERED = '1';
  env.GIT_TERMINAL_PROMPT = '0';
  env.AICODER_SANDBOX = '1';
  env.AICODER_SANDBOX_HOME = home;
  if (settings && settings.sandboxScrubSecrets !== false) scrubSecrets(env);
  return env;
}

function listFiles(root, limit) {
  const out = new Map();
  let count = 0;
  function visit(dir) {
    if (limit && count >= limit) return;
    let ents;
    try { ents = fs.readdirSync(dir, { withFileTypes: true }); } catch (_) { return; }
    for (const e of ents) {
      if (limit && count >= limit) return;
      if (SKIP_DIRS.has(e.name)) continue;
      const full = path.join(dir, e.name);
      if (e.isDirectory()) { visit(full); continue; }
      if (!e.isFile()) continue;
      try {
        const st = fs.statSync(full);
        out.set(path.relative(root, full).replace(/\\/g, '/'), { size: st.size, mtimeMs: st.mtimeMs, file: full });
        count++;
      } catch (_) {}
    }
  }
  visit(root);
  return out;
}

function diffSnapshots(before, after) {
  const changed = [];
  for (const [rel, st] of after) {
    const old = before.get(rel);
    if (!old) changed.push({ path: rel, change: 'created', size: st.size });
    else if (old.size !== st.size || Math.abs(old.mtimeMs - st.mtimeMs) > 1) changed.push({ path: rel, change: 'modified', size: st.size });
  }
  for (const [rel] of before) if (!after.has(rel)) changed.push({ path: rel, change: 'deleted', size: 0 });
  return changed.slice(0, 200);
}

function audit(entry) {
  try {
    const dir = path.join(store.dirs().data, 'sandbox');
    fs.mkdirSync(dir, { recursive: true });
    fs.appendFileSync(path.join(dir, 'runs.jsonl'), JSON.stringify(entry) + '\n', 'utf8');
  } catch (_) {}
}

function cleanupHome(env) {
  const home = env && env.AICODER_SANDBOX_HOME;
  if (!home) return;
  try { fs.rmSync(home, { recursive: true, force: true, maxRetries: 2 }); } catch (_) {}
  setTimeout(() => {
    try { fs.rmSync(home, { recursive: true, force: true, maxRetries: 3 }); } catch (_) {}
  }, 500).unref();
}

async function run(command, opts) {
  opts = opts || {};
  let root;
  try { root = workspaceRoot(opts.workspace); } catch (e) { return { ok: false, code: -1, error: e.message }; }
  const guardResult = guard(command, root, opts.settings, opts);
  if (!guardResult.ok) {
    // 需要用户点头才能联网：不打失败审计，交给上层弹确认后带批准标记重跑。
    if (guardResult.needsNetworkApproval) {
      return {
        ok: false,
        code: -1,
        needsNetworkApproval: true,
        networkCommand: String(guardResult.networkCommand || command || ''),
        error: guardResult.error,
        cwd: root,
        command: String(command || ''),
        stdout: '',
        stderr: '',
      };
    }
    audit({ at: new Date().toISOString(), tool: opts.tool || 'sandbox', cwd: root, command: String(command).slice(0, 4000), ok: false, code: -1, error: guardResult.error });
    return { ok: false, code: -1, error: guardResult.error, cwd: root, command: String(command || ''), stdout: '', stderr: '' };
  }
  let cwd;
  try { cwd = resolveInside(root, opts.cwd || '.', 'cwd'); } catch (e) { return { ok: false, code: -1, error: e.message }; }

  // 有可用的容器后端且镜像已就绪时，命令进容器跑；否则退回工作区级隔离，并在结果里标明真实模式。
  let plan = { use: false, reason: '' };
  try { plan = await container.plan(opts.settings); } catch (e) { plan = { use: false, reason: '容器探测失败：' + e.message }; }
  if (plan.use) {
    const res = await container.run(guardResult.command, Object.assign({}, opts, { workspace: root, cwd, plan }));
    if (res) res.plan = plan;
    // 容器里缺命令（镜像没装 python/node）时不要直接判失败：回落到本机真实跑一次，
    // 并在结果里写明这次是回落执行，避免用户误以为代码本身有错。
    const missing = res && (res.code === 127 || /not found|command not found/i.test(String(res.output || '')));
    if (missing) {
      const host = await runHost(guardResult.command, root, cwd, opts);
      host.mode = 'host-fallback';
      host.container = plan;
      host.containerError = String(res.output || '').slice(0, 400);
      return host;
    }
    return res;
  }
  const res = await runHost(guardResult.command, root, cwd, opts);
  res.mode = 'host';
  res.container = plan;
  return res;
}

function runHost(command, root, cwd, opts) {
  return new Promise(resolve => {
    const seconds = Math.max(1, Number(opts.timeout) || 120);
    const cap = outputCap(opts.settings, opts.cap);
    const track = !opts.settings || opts.settings.sandboxTrackChanges !== false;
    const trackLimit = Number(opts.settings && opts.settings.sandboxTrackLimit);
    const before = track ? listFiles(root, trackLimit > 0 ? trackLimit : 0) : null;
    const started = Date.now();
    const env = winproc.ensureWindowsEnv(isolatedEnv(root, opts.settings));
    if (opts.env) Object.assign(env, opts.env);
    let child;
    try {
      child = spawn(command, {
        cwd,
        windowsHide: true,
        env,
        stdio: ['ignore', 'pipe', 'pipe'],
        detached: process.platform !== 'win32',
        shell: true,
      });
    } catch (e) {
      cleanupHome(env);
      return resolve({ ok: false, code: -1, error: e.message, cwd, command: command });
    }

    let stdout = '';
    let stderr = '';
    let timedOut = false;
    let truncated = false;
    const append = (cur, chunk) => {
      const next = cur + chunk;
      if (!cap) return next;
      if (next.length > cap) { truncated = true; return next.slice(-cap); }
      return next;
    };
    const timer = setTimeout(() => {
      timedOut = true;
      try {
        winproc.killTree(child.pid);
      } catch (_) { try { child.kill('SIGKILL'); } catch (_) {} }
    }, seconds * 1000);

    child.stdout.on('data', d => { stdout = append(stdout, text.decodeChunk(d)); });
    child.stderr.on('data', d => { stderr = append(stderr, text.decodeChunk(d)); });
    child.on('error', e => { stderr += '\n' + e.message; });
    child.on('close', code => {
      clearTimeout(timer);
      const durationMs = Date.now() - started;
      let changed = [];
      if (before) {
        const after = listFiles(root, trackLimit > 0 ? trackLimit : 0);
        changed = diffSnapshots(before, after);
      }
      const result = {
        ok: !timedOut && code === 0,
        code,
        timedOut,
        truncated,
        durationMs,
        cwd,
        command: command,
        stdout,
        stderr,
        changed,
        output: [stdout.trim(), stderr.trim()].filter(Boolean).join('\n'),
      };
      audit({
        at: new Date().toISOString(), tool: opts.tool || 'sandbox', cwd, command: command.slice(0, 4000),
        ok: result.ok, code, timedOut, durationMs, changed: changed.map(x => x.path), sandbox: opts.settings && opts.settings.sandboxIsolateEnv !== false,
        scrubbed: opts.settings && opts.settings.sandboxScrubSecrets !== false,
      });
      cleanupHome(env);
      resolve(result);
    });
  });
}

module.exports = { workspaceRoot, resolveInside, isInside, guard, run, listFiles, diffSnapshots, isolatedEnv, runHost };
