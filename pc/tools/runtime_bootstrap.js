'use strict';

// 补齐运行环境：先探测缺什么，再把模型搜到的下载地址真正落地成可执行的运行时。
// 换机后沙盒里没有 python/node 时，靠它补一次，之后所有命令都能直接找到。
const fs = require('fs');
const path = require('path');
const { pipeline } = require('stream/promises');
const { Readable } = require('stream');
const runtimes = require('../core/runtimes');
const sandbox = require('../core/sandbox');

const ALIAS = {
  python: 'python', python3: 'python', py: 'python',
  node: 'node', nodejs: 'node',
};

// 缺什么、去哪儿找：只给官方来源，避免把来路不明的压缩包当成运行时。
const OFFICIAL = {
  python: {
    win: [
      'https://www.python.org/ftp/python/3.12.7/python-3.12.7-embed-amd64.zip',
      'https://www.python.org/downloads/windows/',
    ],
    linux: [
      'https://github.com/astral-sh/python-build-standalone/releases/download/20261215/cpython-3.12.16+20261215-x86_64-unknown-linux-gnu-install_only.tar.gz',
      'https://github.com/astral-sh/python-build-standalone/releases',
    ],
    search: 'python 便携版 官方 下载 压缩包 windows embeddable 或 python-build-standalone linux install_only',
  },
  node: {
    win: [
      'https://registry.npmmirror.com/-/binary/node/v22.23.2/node-v22.23.2-win-x64.zip',
      'https://nodejs.org/dist/latest/',
    ],
    linux: [
      'https://registry.npmmirror.com/-/binary/node/v22.23.2/node-v22.23.2-linux-x64.tar.gz',
      'https://nodejs.org/dist/latest/',
    ],
    search: 'node 下载 linux-x64 tar.gz 或 win-x64 zip，官方或国内镜像均可',
  },
};

function norm(name) {
  return ALIAS[String(name || '').toLowerCase()] || String(name || '').toLowerCase();
}

function platTag(want) {
  const w = String(want || 'auto').toLowerCase();
  if (w === 'win' || w === 'windows') return 'win';
  if (w === 'linux') return 'linux';
  return runtimes.platformTag();
}

async function download(url, dest) {
  fs.mkdirSync(path.dirname(dest), { recursive: true });
  const res = await fetch(url, { redirect: 'follow', headers: { 'User-Agent': 'AI-Coder-runtime-bootstrap' } });
  if (!res.ok) throw new Error('下载失败 HTTP ' + res.status);
  if (!res.body) throw new Error('服务器没有返回文件流');
  await pipeline(Readable.fromWeb(res.body), fs.createWriteStream(dest));
  const size = fs.statSync(dest).size;
  if (!size) throw new Error('下载得到空文件');
  return size;
}

async function unzip(file, dest) {
  fs.mkdirSync(dest, { recursive: true });
  const lower = file.toLowerCase();
  if (lower.endsWith('.zip')) {
    const unzipper = require('unzipper');
    await fs.createReadStream(file).pipe(unzipper.Extract({ path: dest })).promise();
    return 'zip';
  }
  if (lower.endsWith('.tar.gz') || lower.endsWith('.tgz') || lower.endsWith('.tar')) {
    const tar = require('tar');
    await tar.x({ file, cwd: dest });
    return 'tar';
  }
  throw new Error('不认识的压缩格式，只支持 zip / tar.gz / tgz / tar：' + path.basename(file));
}

// 在解压目录里找真正的可执行文件，不猜路径：按名字找，找不到就不登记。
function findExe(dir, name, platform) {
  const win = platform === 'win';
  const want = win
    ? (name === 'python' ? ['python.exe'] : [name + '.exe'])
    : (name === 'python' ? ['python3', 'python'] : [name]);
  const hits = [];
  const walk = (d, depth) => {
    if (depth > 3 || hits.length > 5) return;
    let ents = [];
    try { ents = fs.readdirSync(d, { withFileTypes: true }); } catch (_) { return; }
    for (const e of ents) {
      const p = path.join(d, e.name);
      if (e.isDirectory()) { walk(p, depth + 1); continue; }
      if (want.includes(e.name)) hits.push(p);
    }
  };
  walk(dir, 0);
  return hits;
}

module.exports = {
  name: 'runtime_bootstrap',
  description: '检测沙盒里缺哪种语言运行时（如 python、node）；给了下载地址就下载、解压、登记并校验版本。先不带 url 调用可拿到缺失清单和官方来源，再按返回结果带 url 补齐。',
  parameters: {
    type: 'object',
    properties: {
      name: { type: 'string', description: '要检查或补齐的运行时：python 或 node' },
      url: { type: 'string', description: '可选，压缩包直链（zip/tar.gz）；不给就只做检测并返回官方来源' },
      platform: { type: 'string', enum: ['auto', 'win', 'linux'], description: '目标平台，默认 auto' },
      bin: { type: 'string', description: '可选，可执行文件相对安装目录的子目录，如 bin；省略则由工具自动寻找' },
    },
    required: ['name'],
  },
  async run(args, ctx) {
    const name = norm(args.name);
    if (!name) return { ok: false, output: 'name 不能为空' };
    const wantPlat = String(args.platform || 'auto').toLowerCase();
    const settings = (ctx && ctx.settings) || {};
    const rtRoot = runtimes.rootDir(settings);
    const out = [];

    // 1) 本机与沙盒分别探测，只看真实退出码，不靠推断。
    const localProbe = await runtimes.probe(name + ' --version');
    let boxed = null;
    try {
      const r = await sandbox.run(name + ' --version', { workspace: (ctx && ctx.workspace) || process.cwd(), timeout: 30, settings, tool: 'runtime_bootstrap' });
      boxed = { ok: !!(r && r.ok), output: String((r && r.output) || '').slice(0, 400), mode: r && r.mode };
    } catch (e) { boxed = { ok: false, output: String(e && e.message || e), mode: '' }; }
    out.push('本机：' + (localProbe.ok ? '可用（' + localProbe.output.split(/\r?\n/)[0] + '）' : '不可用'));
    out.push('沙盒：' + (boxed.ok ? '可用（' + boxed.output.split(/\r?\n/)[0] + '）' : '不可用' + (boxed.mode ? '（' + boxed.mode + '）' : '')));

    // 目标平台要跟着「缺的那一侧」走：沙盒跑在 Linux 容器里，就得补 Linux 版，
    // 补 Windows 版塞进容器是没有用的。回落执行也算容器场景，因为那说明容器里缺东西。
    const inContainer = !!(boxed && (boxed.mode === 'container' || boxed.mode === 'host-fallback'));
    const nativeBox = !!(boxed && boxed.ok && boxed.mode !== 'host-fallback');
    let platform;
    if (wantPlat === 'win' || wantPlat === 'windows') platform = 'win';
    else if (wantPlat === 'linux') platform = 'linux';
    else platform = inContainer ? 'linux' : runtimes.platformTag();
    out.push('目标平台：' + platform + (inContainer ? '（沙盒跑在 Linux 容器里）' : '（沙盒与系统同平台）'));
    if (boxed && boxed.ok && boxed.mode === 'host-fallback') {
      out.push('注意：沙盒这次是回落本机跑的，容器里仍然没有 ' + name + '；要在容器里原生跑就得补 Linux 版。');
    }

    const url = String(args.url || '').trim();
    if (!url) {
      const src = OFFICIAL[name] || { search: name + ' 官方 下载', win: [], linux: [] };
      const lines = [
        '检测结果：' + (localProbe.ok && nativeBox ? '本机和沙盒都能跑，不需要补。' : '至少有一边用不了，需要补。'),
        ...out,
        '',
        '要补就用这个工具的 url 参数传下载直链（压缩包 zip 或 tar.gz），它会下载、解压、登记并校验版本。',
        '官方来源（平台 ' + platform + '）：',
        ...[].concat(src[platform] || []).map(u => '- ' + u),
      ];
      if (src.search) lines.push('', '也可以先用联网搜索查：' + src.search);
      lines.push('', '安装位置：' + rtRoot);
      return { ok: localProbe.ok && boxed.ok, output: lines.join('\n') };
    }
    if (!/^https?:\/\//i.test(url)) return { ok: false, output: '只支持 http/https 直链' };

    // 2) 下载 → 解压 → 找可执行文件 → 登记 → 校验
    const fileName = (url.split('?')[0].split('/').pop() || name + '.zip').replace(/[^\w.\-]/g, '_');
    const dl = path.join(rtRoot, 'downloads', fileName);
    let size = 0;
    try {
      // 已经下过的同一个包不重复下载：几十兆重下一次很浪费，也无法在断网时重试。
      if (fs.existsSync(dl) && fs.statSync(dl).size > 1024 * 1024) {
        size = fs.statSync(dl).size;
        out.push('复用已下载的包：' + path.basename(dl) + '（' + (size / 1024 / 1024).toFixed(1) + 'MB）');
      } else {
        size = await download(url, dl);
        out.push('已下载：' + path.basename(dl) + '（' + (size / 1024 / 1024).toFixed(1) + 'MB）');
      }
    }
    catch (e) { return { ok: false, output: out.concat(['下载失败：' + e.message]).join('\n') }; }

    const installDir = path.join(rtRoot, platform + '-' + name);
    fs.rmSync(installDir, { recursive: true, force: true });
    let kind = '';
    try { kind = await unzip(dl, installDir); }
    catch (e) { return { ok: false, output: out.concat(['解压失败：' + e.message]).join('\n') }; }
    out.push('已解压（' + kind + '）到：' + installDir);

    const exeName = platform === 'win' ? (name === 'python' ? 'python.exe' : name + '.exe') : name;
    let exePath = exeName;
    if (args.bin) exePath = path.join(String(args.bin), exeName);
    let abs = path.join(installDir, exePath);
    // 名字撞上同名目录（比如装出来的 python 目录）不能当成可执行文件，必须真去找。
    if (!fs.existsSync(abs) || !fs.statSync(abs).isFile()) {
      const hits = findExe(installDir, name, platform);
      if (!hits.length) {
        return { ok: false, output: out.concat(['解压后没有找到 ' + exeName + '，没有登记。目录内容：' + (fs.readdirSync(installDir).slice(0, 20).join('、') || '空')]).join('\n') };
      }
      abs = hits[0];
      out.push('自动定位到可执行文件：' + path.relative(installDir, abs));
    }
    if (platform !== 'win') { try { fs.chmodSync(abs, 0o755); } catch (_) {} }

    // 跨平台补齐（给容器装 Linux 版）不能在本机跑二进制去校验，那样必然报“不是有效的程序”；
    // 先登记，再到沙盒里真跑一次才算验过，跑不起来就撤掉登记。
    const sameAsHost = (platform === 'win') === (runtimes.platformTag() === 'win');
    if (sameAsHost) {
      const ver = await runtimes.probe(JSON.stringify(abs) + ' --version');
      if (!ver.ok) {
        out.push('校验失败：文件存在但跑不起来（' + String(ver.output || '').slice(0, 200) + '）');
        return { ok: false, output: out.join('\n') };
      }
      var verText = String(ver.output || '').split(/\r?\n/)[0].slice(0, 80);
    } else {
      var verText = '（' + platform + ' 版，改在沙盒里校验）';
    }
    const binRel = path.dirname(path.relative(installDir, abs));
    runtimes.register(name, {
      dir: installDir,
      bin: binRel === '.' ? '' : binRel,
      exe: path.basename(abs),
      platform,
      version: String(verText || '').slice(0, 80),
    }, settings);
    out.push('已登记：' + name + ' → ' + installDir + (binRel && binRel !== '.' ? '（bin：' + binRel + '）' : ''));
    out.push('版本：' + verText);

    // 3) 登记后再跑一次沙盒，确认真能在执行环境里用；跑不起来就撤掉登记，不留假条目。
    try {
      const r2 = await sandbox.run(path.basename(abs) + ' --version', { workspace: (ctx && ctx.workspace) || process.cwd(), timeout: 30, settings, tool: 'runtime_bootstrap' });
      const ok2 = !!(r2 && r2.ok);
      if (!ok2) {
        runtimes.unregister(name, settings, platform);
        out.push('沙盒复测：仍不可用（' + String((r2 && r2.output) || '').slice(0, 200) + '），已撤销登记');
        return { ok: false, output: out.join('\n') };
      }
      out.push('沙盒复测：可用（' + String(r2.output || '').split(/\r?\n/)[0] + '，模式 ' + r2.mode + '）');
      return { ok: true, output: out.join('\n') };
    } catch (e) {
      out.push('沙盒复测异常：' + ((e && e.message) || e));
      return { ok: true, output: out.join('\n') };
    }
  },
};
