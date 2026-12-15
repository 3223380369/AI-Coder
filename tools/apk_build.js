'use strict';

const fs = require('fs');
const path = require('path');
const { inside, walk, run, tail } = require('./_common');
const toolchains = require('../core/toolchains');
const paths = require('../core/paths');
const winproc = require('../core/winproc');

module.exports = {
  name: 'apk_build',
  description: '构建本机 Android 工程并返回 APK：优先用 Gradle Wrapper，也支持项目自带的 build.ps1 / build.py。自动注入设置里的 JDK / Android SDK / Gradle 缓存环境；工程目录、任务、超时都在设置里改。',
  parameters: {
    type: 'object',
    properties: {
      dir: { type: 'string', description: '可选：工程目录；默认用设置里的 APK 工程目录' },
      task: { type: 'string', description: 'Gradle 任务，默认 assembleDebug；自定义脚本会忽略' },
      timeout_sec: { type: 'integer', description: '超时秒数，默认 1800，最多 3600' },
      clean: { type: 'boolean', description: 'Gradle 是否先 clean，默认 false' },
    },
  },
  async run(args, ctx) {
    const settings = ctx.settings || {};
    const configured = paths.expand(settings.apkProjectDir);
    const ws = path.resolve(ctx.workspace || '.');
    let dir;
    if (args.dir) {
      dir = path.resolve(ws, String(args.dir));
      if (configured && dir !== path.resolve(configured) && !dir.startsWith(path.resolve(configured) + path.sep)) {
        try { inside(ws, String(args.dir)); } catch (e) { return { ok: false, output: '工程目录既不在工作区，也不是设置里的 APK 工程目录' }; }
      }
    } else {
      if (!configured) {
        dir = ws;
      } else {
        dir = path.resolve(configured);
      }
    }
    if (!fs.existsSync(dir) || !fs.statSync(dir).isDirectory()) return { ok: false, output: '工程目录不存在：' + dir };

    const wrapper = process.platform === 'win32' ? path.join(dir, 'gradlew.bat') : path.join(dir, 'gradlew');
    const ps1 = path.join(dir, 'build.ps1');
    const py = path.join(dir, 'build.py');
    const tc = toolchains.resolve(settings, dir);
    if (fs.existsSync(wrapper) && (!tc.jdk || !tc.sdk)) {
      const missing = [];
      if (!tc.jdk) missing.push('JDK 17（设置里的 JDK 目录 / JAVA_HOME）');
      if (!tc.sdk) missing.push('Android SDK（设置里的 SDK 目录 / ANDROID_HOME / local.properties）');
      return { ok: false, output: 'Gradle 构建缺少工具链：' + missing.join('、') + '\n请在设置「执行、媒体与构建」里填写，或点“检测构建工具链”。' };
    }
    const toolchainLine = '工具链：' + (tc.jdk ? 'JDK ' + tc.jdk.home : 'JDK 未找到') + ' / ' + (tc.sdk ? 'SDK ' + tc.sdk.home : 'SDK 未找到');
    const timeout = Math.max(1, Number(args.timeout_sec) || Number(settings.apkBuildTimeoutSec) || 1800);
    const steps = [];
    let r;
    if (fs.existsSync(wrapper)) {
      const task = String(args.task || settings.apkTask || 'assembleDebug').trim();
      if (!/^[A-Za-z0-9:_-]+$/.test(task)) return { ok: false, output: 'Gradle 任务名不合法' };
      if (args.clean) {
        const c = process.platform === 'win32'
          ? await run('cmd.exe', ['/c', wrapper, 'clean'], { cwd: dir, timeout, cap: 20000, env: tc.env })
          : await run(wrapper, ['clean'], { cwd: dir, timeout, cap: 20000, env: tc.env });
        steps.push('clean: ' + (c.ok ? 'ok' : '失败'));
        if (!c.ok) return { ok: false, output: 'clean 失败\n' + tail(c.stderr || c.stdout || c.error, 16) };
      }
      r = process.platform === 'win32'
        ? await run('cmd.exe', ['/c', wrapper, task], { cwd: dir, timeout, cap: 30000, env: tc.env })
        : await run(wrapper, [task], { cwd: dir, timeout, cap: 30000, env: tc.env });
      steps.push('Gradle ' + task);
    } else if (fs.existsSync(ps1)) {
      r = await run(winproc.powershellExe(), ['-NoProfile', '-ExecutionPolicy', 'Bypass', '-File', ps1], { cwd: dir, timeout, cap: 30000, env: tc.env });
      steps.push('build.ps1');
    } else if (fs.existsSync(py)) {
      r = await run('python', [py], { cwd: dir, timeout, cap: 30000, env: tc.env });
      steps.push('build.py');
    } else {
      return { ok: false, output: '工程里没有 gradlew.bat / gradlew / build.ps1 / build.py，无法自动构建' };
    }
    if (!r.ok) {
      return { ok: false, output: '构建失败（' + (r.timedOut ? '超时' : '退出码 ' + r.code) + '）\n' + toolchainLine + '\n' + steps.join('\n') + '\n' + tail((r.stderr || '') + '\n' + (r.stdout || ''), 20) };
    }

    let apk = '';
    const roots = ['build/out', 'build/outputs/apk', 'app/build/outputs/apk', 'proj/build/outputs/apk'].map(p => path.join(dir, p));
    for (const root of roots) {
      if (!fs.existsSync(root)) continue;
      const files = walk(root, { limit: 500, depth: 12 }).filter(f => f.toLowerCase().endsWith('.apk'));
      files.sort((a, b) => fs.statSync(b).mtimeMs - fs.statSync(a).mtimeMs);
      if (files[0]) { apk = files[0]; break; }
    }
    const lines = [toolchainLine, '构建成功：' + steps.join(' / ')].filter(Boolean);
    if (apk) lines.push('APK: ' + apk, '大小: ' + (fs.statSync(apk).size / 1048576).toFixed(2) + ' MB');
    else lines.push('构建成功但没找到 APK，检查产物目录（build/out、build/outputs/apk 等）。');
    lines.push('', tail((r.stdout || '') + '\n' + (r.stderr || ''), 10));
    return { ok: true, output: lines.join('\n').slice(0, 12000) };
  },
};
