'use strict';

const assert = require('assert');
const fs = require('fs');
const os = require('os');
const path = require('path');
const sandbox = require('../core/sandbox');
const project = require('../tools/run_project');
const runCode = require('../tools/run_code');
const runTests = require('../tools/run_tests');

function tmpWorkspace() {
  return fs.mkdtempSync(path.join(os.tmpdir(), 'aicoder-sbx-test-'));
}

(async () => {
  const ws = tmpWorkspace();
  try {
    // 1) 路径与命令护栏
    assert.strictEqual(sandbox.guard('echo hi', ws, {}).ok, true);
    assert.strictEqual(sandbox.guard('type C:\\Windows\\win.ini', ws, {}).ok, false);
    assert.strictEqual(sandbox.guard('type C:/Windows/win.ini', ws, {}).ok, false);
    assert.strictEqual(sandbox.guard('type \\\\server\\share\\secret.txt', ws, {}).ok, false);
    assert.strictEqual(sandbox.guard('echo https://example.com', ws, {}).ok, true);
    assert.strictEqual(sandbox.guard('cd .. && dir', ws, {}).ok, false);
    assert.strictEqual(sandbox.guard('npm install', ws, { sandboxBlockNetwork: true }).ok, false);
    assert.strictEqual(sandbox.guard('npm test', ws, { sandboxBlockNetwork: true }).ok, true);

    // 1b) 敏感环境变量默认不进子进程；显式关闭才保留
    process.env.AICODER_TEST_SECRET = 'value';
    try {
      const scrubbed = sandbox.isolatedEnv(ws, { sandboxIsolateEnv: false, sandboxScrubSecrets: true });
      assert.ok(!('AICODER_TEST_SECRET' in scrubbed), '敏感变量未清除');
      const kept = sandbox.isolatedEnv(ws, { sandboxIsolateEnv: false, sandboxScrubSecrets: false });
      assert.strictEqual(kept.AICODER_TEST_SECRET, 'value');
    } finally {
      delete process.env.AICODER_TEST_SECRET;
    }

    // 2) 真正执行、隔离 HOME/TEMP、记录改动文件
    fs.writeFileSync(path.join(ws, 'base.txt'), 'base', 'utf8');
    fs.writeFileSync(path.join(ws, 'make.js'), "const fs=require('fs'); fs.writeFileSync('made-by-sandbox.txt','x'); console.log('HOME='+process.env.HOME); console.log('sandbox-ok')", 'utf8');
    const r = await sandbox.run(
      'node "make.js"',
      { workspace: ws, timeout: 20, settings: { sandboxTrackChanges: true, toolOutputCap: 4000, sandboxIsolateEnv: true } }
    );
    assert.strictEqual(r.ok, true, r.output);
    assert.ok(r.output.includes('sandbox-ok'), r.output);
    assert.ok(!r.output.includes(os.homedir()), 'HOME 未隔离：' + r.output);
    assert.ok(r.changed.some(x => x.path === 'made-by-sandbox.txt' && x.change === 'created'), JSON.stringify(r.changed));

    // 3) 超时后终止进程树
    const t = await sandbox.run('node -e "setTimeout(()=>{},5000)"', {
      workspace: ws,
      timeout: 1,
      settings: { toolOutputCap: 2000, sandboxTrackChanges: false },
    });
    assert.strictEqual(t.timedOut, true, t.output);
    assert.strictEqual(t.ok, false);

    // 4) 项目识别：不执行也能 preview 出真实命令
    fs.writeFileSync(path.join(ws, 'package.json'), JSON.stringify({
      name: 'sandbox-fixture',
      scripts: { test: 'node check.js', lint: 'node check.js', build: 'node check.js' },
    }), 'utf8');
    fs.writeFileSync(path.join(ws, 'check.js'), 'console.log("project-run-ok")', 'utf8');
    const p = project.detect(ws, 'test', {});
    assert.ok(p, '未识别 package.json');
    assert.ok(p.command.startsWith('npm'), p.command);
    assert.strictEqual(p.command, 'npm run test');

    // 5) 设置未允许执行时：真正执行必须拒绝；只读 preview 仍可识别命令
    const gatedRun = await project.run({ task: 'test' }, { workspace: ws, settings: {} });
    assert.strictEqual(gatedRun.ok, false);
    assert.ok(gatedRun.output.includes('未启用'), gatedRun.output);
    const gatedPreview = await project.run({ task: 'test', preview: true }, { workspace: ws, settings: {} });
    assert.strictEqual(gatedPreview.ok, true, gatedPreview.output);
    assert.ok(gatedPreview.output.includes('未执行'), gatedPreview.output);

    // 6) preview 只识别、不执行
    const preview = await project.run({ task: 'test', preview: true }, {
      workspace: ws,
      settings: { allowCodeExec: true, testTimeoutSec: 20, sandboxBlockNetwork: true, toolOutputCap: 2000 },
    });
    assert.strictEqual(preview.ok, true, preview.output);
    assert.ok(preview.output.includes('未执行'), preview.output);

    // 7) 真正执行 npm 项目任务，返回退出码和日志
    const ran = await project.run({ task: 'test', timeout_sec: 30 }, {
      workspace: ws,
      settings: { allowCodeExec: true, testTimeoutSec: 30, sandboxBlockNetwork: true, toolOutputCap: 4000, sandboxTrackChanges: true, sandboxIsolateEnv: true },
    });
    assert.strictEqual(ran.ok, true, ran.output);
    assert.ok(ran.output.includes('project-run-ok'), ran.output);
    assert.ok(ran.output.includes('退出码：0'), ran.output);

    // 8) 单段代码执行与门禁
    const noGate = await runCode.run({ lang: 'node', code: 'console.log(1)' }, { workspace: ws, settings: {} });
    assert.strictEqual(noGate.ok, false);
    assert.ok(noGate.output.includes('未启用'), noGate.output);
    const testsGate = await runTests.run({ kind: 'test' }, { workspace: ws, settings: {} });
    assert.strictEqual(testsGate.ok, false);
    assert.ok(testsGate.output.includes('未启用'), testsGate.output);
    const inline = await runCode.run({ lang: 'node', code: 'console.log("inline-ok")' }, {
      workspace: ws,
      settings: { allowCodeExec: true, codeTimeoutSec: 20, sandboxBlockNetwork: true, toolOutputCap: 4000, sandboxIsolateEnv: true, sandboxTrackChanges: false },
    });
    assert.strictEqual(inline.ok, true, inline.output);
    assert.ok(inline.output.includes('inline-ok'), inline.output);

    // 9) 运行时检测为只读，不依赖代码执行开关
    const doctor = require('../tools/sandbox_doctor');
    const dr = await doctor.run({ timeout_sec: 2 }, { workspace: ws, settings: {} });
    assert.strictEqual(dr.ok, true, dr.output);
    assert.ok(dr.output.includes('沙盒执行环境检测'), dr.output);

    console.log('sandbox checks passed');
  } finally {
    try { fs.rmSync(ws, { recursive: true, force: true }); } catch (_) {}
  }
})().catch(e => {
  console.error(e.stack || e.message);
  process.exit(1);
});
