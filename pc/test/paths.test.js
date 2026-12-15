'use strict';

const assert = require('assert');
const fs = require('fs');
const os = require('os');
const path = require('path');
const paths = require('../core/paths');
const resources = require('../core/resources');

const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'aicoder-paths-'));
const dataDir = path.join(tmp, 'data');
const dataWs = path.join(dataDir, 'workspace');
fs.mkdirSync(dataWs, { recursive: true });

const oldWs = process.env.AICODER_WORKSPACE;
const oldRuntime = process.env.AICODER_RUNTIME;
const oldModels = process.env.AICODER_MODEL_DIRS;
delete process.env.AICODER_WORKSPACE;
delete process.env.AICODER_RUNTIME;
delete process.env.AICODER_MODEL_DIRS;

try {
  const missing = paths.resolveWorkspace({ workspace: path.join(tmp, 'missing') }, dataDir);
  assert.strictEqual(missing.effective, dataWs, '设置路径不存在时必须回退到数据目录工作区');
  assert.strictEqual(missing.source, '数据目录');
  assert.ok(missing.fallbackUsed);

  process.env.AICODER_WORKSPACE = dataWs;
  const envWs = paths.resolveWorkspace({ workspace: path.join(tmp, 'missing') }, path.join(tmp, 'other-data'));
  assert.strictEqual(envWs.source, 'AICODER_WORKSPACE', '环境变量工作区应优先于数据目录');

  const rel = paths.expand('runtime');
  assert.ok(path.isAbsolute(rel), '相对路径应按工程根解析成绝对路径');

  const models = paths.modelDirInfo({ modelDirs: [path.join(tmp, 'models-a'), 'relative-models'] }, dataDir);
  assert.ok(models.items.some(x => x.path === path.join(tmp, 'models-a')));
  assert.ok(models.items.some(x => x.path === path.join(paths.appRoot(), 'relative-models')));

  const resources = require('../core/resources');
  const def = require('../core/settings-schema').DEFAULTS;
  resources.configure(Object.assign({}, def, { runtimeDir: path.join(tmp, 'empty-runtime') }));
  const dirs = resources.runtimeDirs();
  assert.ok(dirs.length >= 2, '自定义 runtime 之外必须保留随包候选');
  assert.strictEqual(dirs[0].source, '设置');
  const manifest = resources.manifest();
  assert.ok(manifest.assets.find(x => x.name === 'llama-server').ok, '自定义 runtime 缺资源时必须回退到随包 llama');
  assert.ok(resources.ffmpegPath(), '必须能动态定位 ffmpeg');
  assert.ok(resources.asrDir(), '必须能动态定位 ASR 模型');
  const media = require('../core/media');
  assert.ok(media.ffmpegPath, '媒体工具的 ffmpegPath 必须走动态 getter');

  const report = resources.report(Object.assign({}, def, { runtimeDir: path.join(tmp, 'empty-runtime') }), { dataDir, workspace: dataWs });
  assert.ok(report.output.includes('运行时根'));
  assert.ok(report.data.runtime.assets.length >= 4);
  assert.ok(report.data.workspace.effective);
} finally {
  if (oldWs === undefined) delete process.env.AICODER_WORKSPACE; else process.env.AICODER_WORKSPACE = oldWs;
  if (oldRuntime === undefined) delete process.env.AICODER_RUNTIME; else process.env.AICODER_RUNTIME = oldRuntime;
  if (oldModels === undefined) delete process.env.AICODER_MODEL_DIRS; else process.env.AICODER_MODEL_DIRS = oldModels;
}

console.log('path/resource checks passed');
