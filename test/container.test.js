'use strict';

// 容器执行后端：探测、拒绝条件、降级标注。本机没有容器时也必须给出真实原因，不能假装隔离。
const assert = require('assert');
const fs = require('fs');
const os = require('os');
const path = require('path');
const container = require('../core/container');
const sandbox = require('../core/sandbox');

(async () => {
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'container-'));

  // 1. 探测结果结构完整
  const found = await container.detect(true);
  assert.ok(Array.isArray(found.backends) && found.backends.length >= 2);
  for (const b of found.backends) {
    assert.ok(typeof b.name === 'string');
    assert.strictEqual(typeof b.installed, 'boolean');
    assert.strictEqual(typeof b.ready, 'boolean');
  }
  assert.ok(found.wsl && typeof found.wsl === 'object');

  // 2. 关闭时必须明确拒绝，并说明原因
  const off = await container.plan({ sandboxContainerBackend: 'off', sandboxContainerImage: 'x' });
  assert.strictEqual(off.use, false);
  assert.ok(/关闭/.test(off.reason), '应当说明是被设置关掉的：' + off.reason);

  // 3. 没配镜像时不能启用（即使装了容器）
  const noImage = await container.plan({ sandboxContainerBackend: 'auto', sandboxContainerImage: '' });
  assert.strictEqual(noImage.use, false);
  const ready = found.backends.filter(b => b.ready);
  if (ready.length) assert.ok(/镜像/.test(noImage.reason), '有容器但没镜像时应指向镜像：' + noImage.reason);
  else assert.ok(/没有 Docker|守护进程/.test(noImage.reason), '没有容器时应说明原因：' + noImage.reason);

  // 4. 指定后端但该后端不可用时，不能退回别的后端
  const missingOne = found.backends.find(b => !b.ready);
  if (missingOne) {
    const p = await container.plan({ sandboxContainerBackend: missingOne.name, sandboxContainerImage: 'x' });
    assert.strictEqual(p.use, false);
  }

  // 5. 镜像不存在时如实报错
  if (ready.length) {
    const r = await container.imageReady(ready[0], '一定不存在的镜像:latest');
    assert.strictEqual(r.ok, false);
    assert.ok(r.error && r.error.length > 0);
  } else {
    const r = await container.imageReady({ name: 'docker' }, 'x');
    assert.strictEqual(r.ok, false);
  }

  // 6. 路径映射（容器内一律 /ws；WSL 后端还要把 Windows 路径翻成挂载路径）
  assert.strictEqual(container.winToMount(path.join(tmp, 'a', 'b'), tmp), '/ws/a/b');
  assert.strictEqual(container.winToMount(tmp, tmp), '/ws');
  if (process.platform === 'win32') {
    assert.strictEqual(container.winPathToWsl('D:\\code\\app\\a.js'), '/mnt/d/code/app/a.js');
    assert.strictEqual(container.winPathToWsl('C:\\'), '/mnt/c');
  }

  // 7. WSL 里的 docker 被识别成一个独立后端，且带上发行版名
  for (const b of found.backends.filter(x => x.name === 'wsl-docker')) {
    assert.ok(typeof b.distro === 'string' && b.distro.length > 0, 'WSL 后端必须带发行版名');
    assert.strictEqual(typeof b.ready, 'boolean');
  }
  // 指定 wsl-docker 但没有可用 WSL 后端时，必须拒绝而不是退回别的后端
  if (!found.backends.some(b => b.name === 'wsl-docker' && b.ready)) {
    const p = await container.plan({ sandboxContainerBackend: 'wsl-docker', sandboxContainerImage: 'x' });
    assert.strictEqual(p.use, false);
  }

  // 7. 容器不可用时，普通执行仍照常工作，并在结果里标清是工作区沙盒而非容器
  const res = await sandbox.run('node -e "console.log(42)"', { workspace: tmp, settings: {}, timeout: 60, tool: 'test' });
  assert.strictEqual(res.ok, true, '普通执行失败：' + (res.error || res.stderr));
  assert.strictEqual(res.mode, 'host', '没有容器时必须标明是宿主机沙盒');
  assert.ok(res.container && res.container.use === false, '应当带上容器不可用的原因');
  assert.ok(String(res.output).includes('42'));

  // 8. 容器模式的审计与结果结构（不可用时直接给出失败，不偷偷退回宿主）
  const fakePlan = { use: true, backend: '一定不存在的后端', image: 'x' };
  const fail = await container.run('echo hi', { workspace: tmp, settings: {}, plan: fakePlan, timeout: 10 });
  assert.strictEqual(fail.ok, false, '后端不存在时必须失败，而不是回退');
  assert.ok(fail.code !== 0);

  console.log('container PASS：探测、关闭、缺镜像、指定后端不可用、镜像缺失、路径映射、宿主机降级标注都符合预期');
})().catch(e => {
  console.error(e);
  process.exit(1);
});
