'use strict';

const store = require('../core/store');
const container = require('../core/container');

const DISTRO = 'AICoder-Container';

// 包名只放行常规字符，避免拼进命令行后变成别的命令。
function safePkg(x) {
  return /^[A-Za-z0-9][A-Za-z0-9._+-]*$/.test(String(x || '').trim());
}

module.exports = {
  name: 'sandbox_repair',
  description: '自检并修复容器执行环境：补齐防火墙工具、把防火墙后端切成兼容模式、写入容器解析配置、拉起守护进程；还能把额外系统工具（git、curl、ffmpeg、build-essential 等）装进容器镜像并固化，之后每次起容器都直接可用。容器跑不起来、或容器里缺命令时用它。',
  parameters: {
    type: 'object',
    properties: {
      packages: {
        type: 'array',
        items: { type: 'string' },
        description: '要装进容器镜像的系统软件包名，如 git、curl、ffmpeg、build-essential、nano。留空则只做环境自检与修复。',
      },
      distro: { type: 'string', description: '子系统发行版名，默认用自带的那个' },
    },
    required: [],
  },
  async run(args, ctx) {
    const settings = (ctx && ctx.settings) || store.getSettings();
    const distro = String((args && args.distro) || DISTRO).trim() || DISTRO;
    const lines = [];

    const rep = await container.repairWsl(distro);
    lines.push('容器环境自检与修复（' + distro + '）：');
    for (const s of rep.steps) {
      lines.push((s.ok ? '  ✓ ' : '  ✗ ') + s.step + (s.out ? '：' + String(s.out).replace(/\s+/g, ' ').slice(0, 160) : ''));
    }
    lines.push('守护进程：' + (rep.ok ? '已就绪' : (rep.missing ? '这台机器上还没有能用的容器发行版；不装它也能照常跑代码，只是少了一层隔离' : '仍未就绪，容器执行暂时用不了')));

    const wanted = Array.isArray(args && args.packages) ? args.packages.map(String).map(x => x.trim()).filter(Boolean) : [];
    const bad = wanted.filter(x => !safePkg(x));
    if (bad.length) {
      lines.push('这些包名不合法，已跳过：' + bad.join('、'));
    }
    const pkgs = wanted.filter(safePkg).slice(0, 40);

    if (!rep.ok) {
      return { ok: false, output: lines.join('\n'), data: { repair: rep } };
    }
    if (!pkgs.length) {
      lines.push('这次没有要求装额外工具。');
      return { ok: true, output: lines.join('\n'), data: { repair: rep, installed: [] } };
    }

    const image = String(settings.sandboxContainerImage || '').trim();
    if (!image) {
      lines.push('没有配置容器镜像，装不了工具。去设置里选一个镜像再试。');
      return { ok: false, output: lines.join('\n'), data: { repair: rep } };
    }

    // 装进一个临时容器，成功后把结果固化成镜像，这样以后的容器都带着这些工具。
    const tag = 'aicoder-install-' + Date.now();
    lines.push('开始把工具装进容器镜像「' + image + '」：' + pkgs.join('、') + '（要联网，耗时可能几分钟）');
    const inst = await container.wslExec(distro, [
      'docker', 'run', '--name', tag, '--network', 'bridge', image,
      'sh', '-c', 'apt-get update -qq && DEBIAN_FRONTEND=noninteractive apt-get install -y -qq ' + pkgs.join(' '),
    ], 600000);
    if (!inst.ok) {
      await container.wslExec(distro, ['docker', 'rm', '-f', tag], 30000);
      const tail = String(inst.stderr || inst.stdout || '').split(/\r?\n/).filter(Boolean).slice(-6).join(' | ').slice(0, 400);
      lines.push('装包失败：' + (tail || '没有输出'));
      return { ok: false, output: lines.join('\n'), data: { repair: rep, failed: pkgs, tail } };
    }

    const commit = await container.wslExec(distro, ['docker', 'commit', tag, image], 240000);
    await container.wslExec(distro, ['docker', 'rm', '-f', tag], 30000);
    if (!commit.ok) {
      const tail = String(commit.stderr || '').slice(0, 300);
      lines.push('工具装上了但没能固化进镜像（这次起的容器已经用完就没了）：' + tail);
      return { ok: false, output: lines.join('\n'), data: { repair: rep, installed: pkgs, committed: false } };
    }

    // 核对：重新起一个干净容器，逐个查命令在不在。
    const verify = [];
    for (const p of pkgs) {
      const r = await container.wslExec(distro, ['docker', 'run', '--rm', '--network', 'none', image, 'sh', '-c', 'command -v ' + p + ' >/dev/null && echo YES || echo NO'], 120000);
      verify.push({ name: p, ok: /YES/.test(String(r.stdout || '')) });
    }
    for (const v of verify) lines.push((v.ok ? '  ✓ ' : '  ✗ ') + v.name + (v.ok ? ' 已在镜像里' : ' 没找到，包名可能不对'));
    const allOk = verify.every(v => v.ok);
    lines.push(allOk ? '工具已经固化进镜像，以后每次起容器都直接可用。' : '有工具没装上，检查包名后可以再试一次。');
    return { ok: allOk, output: lines.join('\n'), data: { repair: rep, image, installed: pkgs, verify, committed: true } };
  },
};
