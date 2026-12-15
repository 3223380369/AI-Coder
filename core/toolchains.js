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
  };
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
  lines.push((r.wrapper ? '  ✓ ' : '  ✗ ') + 'Gradle      ' + (r.wrapper || '工程中没有 gradlew.bat / gradlew'));
  if (r.warnings.length) {
    lines.push('', '需要处理：');
    for (const w of r.warnings) lines.push('  · ' + w);
  } else {
    lines.push('', '结论：JDK 与 Android SDK 已就绪' + (r.wrapper ? '，可以构建 Gradle 工程。' : '；当前工程没有 Gradle Wrapper，apk_build 会走 build.ps1 / build.py。'));
  }
  return { ok: !!r.jdk && !!r.sdk, output: lines.join('\n'), data: { jdk: r.jdk, sdk: r.sdk, wrapper: r.wrapper, warnings: r.warnings } };
}

module.exports = { resolve, describe, report, readLocalProperties, sdkDirs };
