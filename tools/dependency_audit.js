'use strict';

const fs = require('fs');
const path = require('path');
const { inside } = require('./_common');

function collect(projectDir) {
  const pkgPath = path.join(projectDir, 'package.json');
  const lockPath = path.join(projectDir, 'package-lock.json');
  let pkg = null;
  let lock = null;
  try { pkg = JSON.parse(fs.readFileSync(pkgPath, 'utf8')); } catch (_) {}
  try { lock = JSON.parse(fs.readFileSync(lockPath, 'utf8')); } catch (_) {}
  const deps = [];
  if (lock && lock.packages) {
    for (const [k, v] of Object.entries(lock.packages)) {
      if (!k || !v || !v.version) continue;
      const name = k.replace(/^.*node_modules\//, '');
      if (!name || name === k && !k.includes('node_modules/')) continue;
      deps.push({ name, version: v.version, dev: !!v.dev });
    }
  } else if (lock && lock.dependencies) {
    for (const [name, v] of Object.entries(lock.dependencies)) if (v && v.version) deps.push({ name, version: v.version, dev: !!v.dev });
  }
  return { pkg, lock, deps };
}

module.exports = {
  name: 'dependency_audit',
  description: '检查 npm 依赖漏洞（OSV.dev 批量查询）并标出 git/http 依赖、安装脚本、缺失 integrity 等供应链风险。只读 package.json/package-lock。',
  parameters: {
    type: 'object',
    properties: {
      path: { type: 'string', description: '工作区内的项目目录，默认 .' },
      max_packages: { type: 'integer', description: '最多查询依赖数，默认 200' },
    },
  },
  async run(args, ctx) {
    const ws = path.resolve(ctx.workspace || '.');
    const dir = inside(ws, args.path || '.');
    const { pkg, lock, deps } = collect(dir);
    if (!pkg && !lock) return { ok: false, output: '目录下没有 package.json / package-lock.json' };

    const local = [];
    if (pkg) {
      const all = Object.assign({}, pkg.dependencies, pkg.devDependencies);
      for (const [name, ver] of Object.entries(all)) {
        if (/^(?:git\+|http:|https:|file:|link:)/i.test(String(ver))) local.push({ sev: 'medium', name, msg: '非 registry 依赖：' + ver });
      }
      const scripts = pkg.scripts || {};
      for (const k of ['preinstall', 'install', 'postinstall', 'prepare']) {
        if (scripts[k]) local.push({ sev: 'info', name: 'scripts.' + k, msg: '安装期执行脚本：' + String(scripts[k]).slice(0, 160) });
      }
    }
    if (lock && lock.packages) {
      for (const [k, v] of Object.entries(lock.packages)) {
        if (!k || !v) continue;
        if (!v.integrity && v.resolved && !v.link) local.push({ sev: 'low', name: k.replace(/^.*node_modules\//, ''), msg: 'lock 条目缺少 integrity' });
      }
    }

    const pkgs = Array.from(new Map(deps.map(d => [d.name + '@' + d.version, d])).values())
      .filter(d => d.name && d.version)
      .slice(0, Math.max(1, Math.min(500, Number(args.max_packages) || 200)));
    let vulns = [];
    let queryError = '';
    if (pkgs.length) {
      try {
        const res = await fetch('https://api.osv.dev/v1/querybatch', {
          method: 'POST',
          headers: { 'content-type': 'application/json' },
          body: JSON.stringify({ queries: pkgs.map(d => ({ package: { name: d.name, ecosystem: 'npm' }, version: d.version })) }),
          signal: AbortSignal.timeout(30000),
        });
        if (!res.ok) throw new Error('OSV HTTP ' + res.status);
        const data = await res.json();
        const results = Array.isArray(data.results) ? data.results : [];
        results.forEach((r, i) => {
          for (const v of (r.vulns || [])) {
            const d = pkgs[i];
            vulns.push({ name: d.name, version: d.version, id: v.id, summary: v.summary || '', severity: (v.database_specific && v.database_specific.severity) || '' });
          }
        });
      } catch (e) { queryError = e.message; }
    }

    const lines = ['依赖 ' + deps.length + ' 个，查询 ' + pkgs.length + ' 个。'];
    if (queryError) lines.push('OSV 查询失败：' + queryError + '（本地供应链检查仍已执行）');
    if (vulns.length) {
      lines.push('', '已知漏洞 ' + vulns.length + ' 条：');
      for (const v of vulns.slice(0, 120)) lines.push('  [' + (v.severity || 'unknown') + '] ' + v.name + '@' + v.version + '  ' + v.id + '  ' + v.summary.slice(0, 120));
    } else if (!queryError) lines.push('OSV 未返回已知漏洞。');
    if (local.length) {
      lines.push('', '供应链/配置提示 ' + local.length + ' 条：');
      for (const l of local.slice(0, 80)) lines.push('  [' + l.sev + '] ' + l.name + '  ' + l.msg);
    }
    if (!vulns.length && !local.length) lines.push('未发现明显依赖问题；这不等于没有漏洞，发布前仍建议跑 npm audit / osv-scanner。');
    return { ok: true, output: lines.join('\n').slice(0, 24000) };
  },
};
