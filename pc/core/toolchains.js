'use strict';

const fs = require('fs');
const path = require('path');
const { execFile } = require('child_process');
const paths = require('./paths');

function exists(p) {
  try { return !!p && fs.existsSync(p); } catch (_) { return false; }
}

function isDir(p) {
  try { return exists(p) && fs.statSync(p).isDirectory(); } catch (_) { return false; }
}

function javaName() {
  return process.platform === 'win32' ? 'java.exe' : 'java';
}

function exeName(name) {
  return process.platform === 'win32' ? name + '.exe' : name;
}

function javaIn(home) {
  if (!isDir(home)) return '';
  const p = path.join(home, 'bin', javaName());
  return exists(p) ? p : '';
}

function projectLocalJdk(projectDir) {
  const roots = [
    path.join(projectDir || '', 'tools', 'jdk'),
    path.join(projectDir || '', 'jdk'),
    path.join(projectDir || '', '.jdk'),
  ];
  for (const root of roots) {
    if (!isDir(root)) continue;
    const direct = javaIn(root);
    if (direct) return root;
    let items = [];
    try { items = fs.readdirSync(root, { withFileTypes: true }).filter(x => x.isDirectory()).map(x => x.name).sort().reverse(); } catch (_) {}
    for (const name of items) {
      const inner = path.join(root, name);
      if (javaIn(inner)) return inner;
    }
  }
  return '';
}

function findJdk(settings, projectDir) {
  const routes = [
    ['设置', settings && settings.jdkHome],
    ['JAVA_HOME', process.env.JAVA_HOME],
    ['工程内 JDK', projectLocalJdk(projectDir)],
  ];
  for (const [from, candidate] of routes) {
    const p = paths.expand(candidate);
    if (p && javaIn(p)) return { home: p, java: javaIn(p), from };
  }
  return null;
}

function readLocalProperties(projectDir) {
  const f = path.join(projectDir || '', 'local.properties');
  try {
    if (!exists(f)) return {};
    const out = {};
    for (const line of fs.readFileSync(f, 'utf8').split(/\r?\n/)) {
      const m = line.match(/^\s*([A-Za-z0-9_.-]+)\s*=\s*(.*)\s*$/);
      if (!m) continue;
      out[m[1]] = m[2].replace(/\\\\/g, '\\').replace(/\\:/g, ':').replace(/\s+#.*$/, '').trim();
    }
    return out;
  } catch (_) { return {}; }
}

function sdkDirs(home) {
  const list = d => {
    try {
      return fs.readdirSync(path.join(home, d), { withFileTypes: true })
        .filter(x => x.isDirectory()).map(x => x.name).sort((a, b) => a.localeCompare(b, 'en', { numeric: true })).reverse();
    } catch (_) { return []; }
  };
  return {
    buildTools: list('build-tools'),
    platforms: list('platforms'),
    ndk: list('ndk'),
    cmake: list('cmake'),
    platformTools: exists(path.join(home, 'platform-tools', exeName('adb'))),
    aapt2: (() => {
      const bt = list('build-tools');
      for (const v of bt) {
        const p = path.join(home, 'build-tools', v, exeName('aapt2'));
        if (exists(p)) return p;
      }
      return '';
    })(),
    // 不用 Gradle 的工程要自己走 aapt2 → javac → d8 → zipalign → apksigner，
    // 这几件都在 build-tools 里，版本号目录取最新的那个有文件的。
    btTool: (() => {
      const bt = list('build-tools');
      const win = process.platform === 'win32';
      const find = names => {
        for (const v of bt) {
          for (const n of names) {
            const p = path.join(home, 'build-tools', v, n);
            if (exists(p)) return p;
          }
        }
        return '';
      };
      return {
        aapt2: find(win ? ['aapt2.exe', 'aapt2'] : ['aapt2']),
        d8: find(win ? ['d8.bat', 'd8'] : ['d8']),
        zipalign: find(win ? ['zipalign.exe', 'zipalign'] : ['zipalign']),
        apksigner: find(win ? ['apksigner.bat', 'apksigner'] : ['apksigner']),
      };
    })(),
  };
}

// 打包脚本用 Python 跑，机器上没 Python 就完全打不出包，必须提前讲清楚。
function pythonInfo() {
  return new Promise(done => {
    const cmd = process.platform === 'win32' ? 'python' : 'python3';
    execFile(cmd, ['--version'], { windowsHide: true, timeout: 8000, encoding: 'utf8' }, (err, stdout, stderr) => {
      if (err) return done({ ok: false, path: '', version: '' });
      done({ ok: true, path: cmd, version: String(stdout || stderr || '').trim() });
    });
  });
}

function findSdk(settings, projectDir) {
  const local = readLocalProperties(projectDir);
  const routes = [
    ['设置', settings && settings.androidSdkDir],
    ['ANDROID_HOME', process.env.ANDROID_HOME],
    ['ANDROID_SDK_ROOT', process.env.ANDROID_SDK_ROOT],
    ['local.properties', local['sdk.dir']],
  ];
  for (const [from, candidate] of routes) {
    const p = paths.expand(candidate);
    if (!p || !isDir(p)) continue;
    const dirs = sdkDirs(p);
    return Object.assign({ home: p, from }, dirs);
  }
  return null;
}

function gradleWrapper(projectDir) {
  if (!projectDir) return '';
  const names = process.platform === 'win32' ? ['gradlew.bat', 'gradlew'] : ['gradlew', 'gradlew.bat'];
  for (const name of names) {
    const p = path.join(projectDir, name);
    if (exists(p)) return p;
  }
  return '';
}

function resolve(settings, projectDir) {
  settings = settings || {};
  const root = projectDir ? path.resolve(projectDir) : '';
  const jdk = findJdk(settings, root);
  const sdk = findSdk(settings, root);
  const wrapper = gradleWrapper(root);
  const env = {};
  const pathParts = [];
  if (jdk) {
    env.JAVA_HOME = jdk.home;
    pathParts.push(path.join(jdk.home, 'bin'));
  }
  if (sdk) {
    env.ANDROID_HOME = sdk.home;
    env.ANDROID_SDK_ROOT = sdk.home;
    if (sdk.platformTools) pathParts.push(path.join(sdk.home, 'platform-tools'));
    const latestBuildTools = sdk.buildTools[0];
    if (latestBuildTools) pathParts.push(path.join(sdk.home, 'build-tools', latestBuildTools));
  }
  if (settings.gradleUserHome) env.GRADLE_USER_HOME = paths.expand(settings.gradleUserHome);
  if (pathParts.length) {
    const base = process.env.Path || process.env.PATH || '';
    env.PATH = pathParts.join(';') + (base ? ';' + base : '');
    env.Path = env.PATH;
  }
  const warnings = [];
  if (!jdk) warnings.push('未找到 JDK 17：请设置 JDK 目录或 JAVA_HOME');
  if (!sdk) warnings.push('未找到 Android SDK：请设置 SDK 目录或 ANDROID_HOME');
  if (wrapper && sdk && !sdk.buildTools.length) warnings.push('SDK 中未找到 build-tools');
  if (wrapper && sdk && !sdk.platforms.length) warnings.push('SDK 中未找到 platforms');
  return { jdk, sdk, wrapper, env, warnings, projectDir: root };
}

function describe(settings, projectDir) {
  const r = resolve(settings, projectDir);
  return {
    ok: !!r.jdk,
    jdk: r.jdk,
    sdk: r.sdk,
    wrapper: r.wrapper,
    warnings: r.warnings,
  };
}

function jarVersion(java) {
  return new Promise(resolvePromise => {
    if (!java) return resolvePromise('');
    execFile(java, ['-version'], { windowsHide: true, timeout: 8000, encoding: 'utf8' }, (err, stdout, stderr) => {
      const text = String(stderr || stdout || '').split(/\r?\n/).find(Boolean) || '';
      resolvePromise(text.replace(/^openjdk version\s+/i, '').replace(/"/g, '').trim());
    });
  });
}

async function report(settings, projectDir) {
  const r = resolve(settings, projectDir);
  const ver = await jarVersion(r.jdk && r.jdk.java);
  const lines = ['Android 构建工具链检测'];
  lines.push((r.jdk ? '  ✓ ' : '  ✗ ') + 'JDK        ' + (r.jdk ? `${r.jdk.home}  (${ver || '版本未知'})` : '未找到（设置 JDK 目录或 JAVA_HOME）'));
  if (r.sdk) {
    lines.push('  ✓ SDK        ' + r.sdk.home);
    lines.push('    build-tools: ' + (r.sdk.buildTools.join('、') || '无'));
    lines.push('    platforms:   ' + (r.sdk.platforms.join('、') || '无'));
    lines.push('    platform-tools: ' + (r.sdk.platformTools ? 'adb 可用' : '未找到 adb'));
    lines.push('    NDK:         ' + (r.sdk.ndk.join('、') || '未安装'));
    lines.push('    aapt2:       ' + (r.sdk.aapt2 || '未找到'));
  } else {
    lines.push('  ✗ SDK       未找到（设置 Android SDK 目录或 ANDROID_HOME）');
  }

  // 不用 Gradle 的工程：把这套自带脚本需要的东西一件件查清楚，
  // 缺哪件就直接说缺哪件、怎么补，别让人跑到一半才报错。
  const dir = r.projectDir;
  const scripts = dir ? {
    buildPs1: exists(path.join(dir, 'build.ps1')),
    buildPy: exists(path.join(dir, 'tools', 'build.py')) || exists(path.join(dir, 'build.py')),
    packPy: exists(path.join(dir, 'tools', 'pack_apk.py')) || exists(path.join(dir, 'pack_apk.py')),
  } : { buildPs1: false, buildPy: false, packPy: false };
  const py = await pythonInfo();
  const bt = (r.sdk && r.sdk.btTool) || {};
  const natives = dir ? [
    ['语音/对话原生库', path.join(dir, 'build', 'native', 'libllamajni.so')],
    ['音频原生库', path.join(dir, 'build', 'audio', 'libwhisperjni.so')],
  ].map(([label, p]) => ({ label, path: p, ok: exists(p) })) : [];
  const ks = (process.env.CODEAGENT_KEYSTORE || '').trim() || (dir ? path.join(dir, 'debug.keystore') : '');
  const keystoreOk = !!(ks && exists(ks));

  if (scripts.buildPs1 || scripts.buildPy || scripts.packPy) {
    lines.push('', '自带打包脚本（不用 Gradle 的工程）');
    lines.push((scripts.buildPs1 ? '  ✓ ' : '  ✗ ') + 'build.ps1           ' + (scripts.buildPs1 ? '有' : '缺（一键编译 + 打包 + 签名）'));
    lines.push((scripts.buildPy ? '  ✓ ' : '  ✗ ') + 'tools/build.py      ' + (scripts.buildPy ? '有（aapt2 → javac → d8）' : '缺'));
    lines.push((scripts.packPy ? '  ✓ ' : '  ✗ ') + 'tools/pack_apk.py   ' + (scripts.packPy ? '有（组包 + 对齐 + 签名 + 自校验）' : '缺'));
    lines.push((py.ok ? '  ✓ ' : '  ✗ ') + 'Python              ' + (py.ok ? py.version : '未找到（打包脚本要 Python，装完重开程序）'));
    lines.push((bt.d8 ? '  ✓ ' : '  ✗ ') + 'd8                  ' + (bt.d8 || '缺（build-tools 里的 dex 编译器）'));
    lines.push((bt.zipalign ? '  ✓ ' : '  ✗ ') + 'zipalign            ' + (bt.zipalign || '缺（build-tools 里的对齐工具）'));
    lines.push((bt.apksigner ? '  ✓ ' : '  ✗ ') + 'apksigner           ' + (bt.apksigner || '缺（build-tools 里的签名工具）'));
    lines.push((r.sdk && r.sdk.ndk.length ? '  ✓ ' : '  ✗ ') + 'NDK                 ' + (r.sdk && r.sdk.ndk.length ? r.sdk.ndk.join('、') : '缺（重编原生库才需要；不重编可跳过）'));
    for (const n of natives) lines.push((n.ok ? '  ✓ ' : '  ✗ ') + (n.label + '        ').slice(0, 18) + (n.ok ? '已有' : '缺（首次打包要编，之后复用）'));
    lines.push((keystoreOk ? '  ✓ ' : '  ✗ ') + '签名文件            ' + (keystoreOk ? ks : '缺（放一个 debug.keystore，或用环境变量指定）'));
  }

  lines.push((r.wrapper ? '  ✓ ' : '  ✗ ') + 'Gradle      ' + (r.wrapper || '工程中没有 gradlew.bat / gradlew'));

  const missing = [];
  if (scripts.buildPs1 || scripts.buildPy || scripts.packPy) {
    if (!py.ok) missing.push('装 Python 3，装完重开程序');
    if (!bt.d8) missing.push('SDK 里缺 d8（重装 build-tools）');
    if (!bt.zipalign) missing.push('SDK 里缺 zipalign（重装 build-tools）');
    if (!bt.apksigner) missing.push('SDK 里缺 apksigner（重装 build-tools）');
    if (!r.sdk || !r.sdk.aapt2) missing.push('SDK 里缺 aapt2（重装 build-tools）');
    if (!keystoreOk) missing.push('放一个 debug.keystore 进工程根目录');
  }
  if (!r.jdk) missing.push('装 JDK 17 并在设置里指向它');
  if (!r.sdk) missing.push('装 Android SDK 并在设置里指向它');
  for (const w of r.warnings) if (missing.indexOf(w) < 0) missing.push(w);

  if (missing.length) {
    lines.push('', '需要处理：');
    for (const w of missing) lines.push('  · ' + w);
  } else if (scripts.buildPs1) {
    lines.push('', '结论：工具链齐了。这个工程不用 Gradle，构建走 build.ps1（内置编译 → 组包 → 签名 → 自校验），可以直接打 APK。');
  } else if (r.wrapper) {
    lines.push('', '结论：JDK 与 Android SDK 已就绪，可以构建 Gradle 工程。');
  } else {
    lines.push('', '结论：JDK 与 Android SDK 已就绪；当前工程没有 Gradle Wrapper，也没有自带打包脚本。');
  }
  return {
    ok: !!r.jdk && !!r.sdk,
    output: lines.join('\n'),
    data: { jdk: r.jdk, sdk: r.sdk, wrapper: r.wrapper, warnings: r.warnings, scripts, python: py, natives, keystore: ks, missing },
  };
}

module.exports = { resolve, describe, report, readLocalProperties, sdkDirs };
