'use strict';

const fs = require('fs');
const path = require('path');
const { inside, run, tail } = require('./_common');
const toolchains = require('../core/toolchains');

function pickTool(sdk, name) {
  if (!sdk || !Array.isArray(sdk.buildTools)) return '';
  for (const v of sdk.buildTools) {
    const p = path.join(sdk.home, 'build-tools', v, name);
    try { if (fs.existsSync(p)) return p; } catch (_) {}
  }
  return '';
}

async function callTool(exe, args, env, timeout) {
  if (!exe) return { ok: false, code: -1, stdout: '', stderr: '未找到可执行文件' };
  if (process.platform === 'win32' && /\.(bat|cmd)$/i.test(exe)) {
    return run('cmd.exe', ['/c', exe].concat(args), { timeout: timeout || 120, cap: 30000, env });
  }
  return run(exe, args, { timeout: timeout || 120, cap: 30000, env });
}

function pickImportant(badging) {
  const keep = ['package:', 'sdkVersion', 'targetSdkVersion', 'application-label', 'application-label-zh', 'launchable-activity', 'uses-permission', 'native-code', 'application-icon'];
  return String(badging || '').split(/\r?\n/).filter(l => keep.some(k => l.startsWith(k) || l.includes(k))).slice(0, 24);
}

module.exports = {
  name: 'apk_verify',
  description: '核验安卓安装包是不是真的能装、有没有签名、里面装了什么：验 v1/v2/v3 签名与证书、读包名版本与启动页面、列包内文件和权限。打包之后必须跑这一步，不能只凭“打完了”就交付。',
  parameters: {
    type: 'object',
    properties: {
      apk: { type: 'string', description: '安装包路径（工作区内相对路径或绝对路径）' },
      list_files: { type: 'boolean', description: '是否列出包内文件，默认 true' },
      file_limit: { type: 'integer', description: '最多列多少个包内文件，默认 40' },
    },
    required: ['apk'],
  },
  async run(args, ctx) {
    const ws = ctx.workspace || process.cwd();
    let apk = String(args.apk || '').trim();
    if (!apk) return { ok: false, output: '缺少 apk 路径' };
    if (!path.isAbsolute(apk)) {
      try { apk = inside(ws, apk); } catch (e) { return { ok: false, output: e.message }; }
    }
    if (!fs.existsSync(apk)) return { ok: false, output: '安装包不存在：' + apk };
    const st = fs.statSync(apk);
    const tc = toolchains.resolve(ctx.settings || {}, path.dirname(apk));
    if (!tc.sdk) return { ok: false, output: '没找到 Android SDK，先在设置里填 SDK 目录' };
    const signer = pickTool(tc.sdk, process.platform === 'win32' ? 'apksigner.bat' : 'apksigner');
    const aapt = pickTool(tc.sdk, process.platform === 'win32' ? 'aapt.exe' : 'aapt');
    const aapt2 = pickTool(tc.sdk, process.platform === 'win32' ? 'aapt2.exe' : 'aapt2');
    if (!signer && !aapt && !aapt2) return { ok: false, output: 'SDK 里没有 apksigner / aapt，无法核验' };
    const env = Object.assign({}, tc.env);
    if (tc.jdk && tc.jdk.home) env.JAVA_HOME = tc.jdk.home;
    const lines = [];
    lines.push('安装包: ' + path.basename(apk));
    lines.push('路径: ' + apk);
    lines.push('大小: ' + st.size + ' 字节 (' + (st.size / 1024).toFixed(1) + ' KB)');
    lines.push('修改时间: ' + st.mtime.toISOString());

    let signedOk = null;
    if (signer) {
      const r = await callTool(signer, ['verify', '--verbose', '--print-certs', apk], env, 120);
      const txt = String(r.stdout || '') + '\n' + String(r.stderr || '');
      signedOk = /^Verifies/im.test(txt.trim());
      const head = txt.split(/\r?\n/).filter(l => l.trim()).slice(0, 12);
      lines.push('', '【签名核验】' + (signedOk ? '通过' : '未通过'));
      for (const l of head) lines.push('  ' + l.trim());
    } else {
      lines.push('', '【签名核验】SDK 里没有 apksigner，跳过');
    }

    let badgeOk = false;
    if (aapt) {
      const r = await callTool(aapt, ['dump', 'badging', apk], env, 120);
      const txt = String(r.stdout || '');
      badgeOk = r.ok && /package:\s*name=/.test(txt);
      lines.push('', '【包信息】' + (badgeOk ? '' : '读取失败'));
      for (const l of pickImportant(txt)) lines.push('  ' + l.trim());
    } else if (aapt2) {
      const r = await callTool(aapt2, ['dump', 'badging', apk], env, 120);
      const txt = String(r.stdout || '');
      badgeOk = r.ok && /package:\s*name=/.test(txt);
      lines.push('', '【包信息】' + (badgeOk ? '' : '读取失败'));
      for (const l of pickImportant(txt)) lines.push('  ' + l.trim());
    }

    if (args.list_files !== false && (aapt || aapt2)) {
      const tool = aapt || aapt2;
      const r = await callTool(tool, ['list', apk], env, 120);
      const all = String(r.stdout || '').split(/\r?\n/).filter(Boolean);
      const limit = Math.max(1, Math.min(500, Number(args.file_limit) || 40));
      lines.push('', '【包内文件】共 ' + all.length + ' 项');
      for (const f of all.slice(0, limit)) lines.push('  ' + f);
      if (all.length > limit) lines.push('  …（还有 ' + (all.length - limit) + ' 项未列出）');
      const hasDex = all.some(x => /^classes.*\.dex$/i.test(x));
      const hasManifest = all.some(x => /^AndroidManifest\.xml$/i.test(x));
      const hasRes = all.some(x => /^resources\.arsc$/i.test(x));
      lines.push('', '【关键文件】清单:' + (hasManifest ? '有' : '缺') + ' 资源表:' + (hasRes ? '有' : '缺') + ' 代码包:' + (hasDex ? '有' : '缺'));
    }

    const ok = signedOk !== false && badgeOk;
    lines.push('', '【结论】' + (ok ? '可以安装：签名有效，包信息可读' : '有问题，先修再交付'));
    return { ok, output: lines.join('\n') };
  },
};
