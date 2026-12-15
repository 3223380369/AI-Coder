'use strict';

const assert = require('assert');
const fs = require('fs');
const os = require('os');
const path = require('path');
const repomap = require('../core/repomap');
const projectIndex = require('../tools/project_index');
const { DEFAULTS } = require('../core/settings-schema');

const root = fs.mkdtempSync(path.join(os.tmpdir(), 'aicoder-repomap-'));
fs.mkdirSync(path.join(root, 'src'), { recursive: true });
fs.mkdirSync(path.join(root, 'assets', 'vendor'), { recursive: true });

fs.writeFileSync(path.join(root, 'src', 'alpha.js'), [
  "'use strict';",
  'function sharedThing(value) { return value + 1; }',
  'class AlphaStore { load() { return sharedThing(1); } }',
  'module.exports = { sharedThing, AlphaStore };',
].join('\n'));

fs.writeFileSync(path.join(root, 'src', 'beta.js'), [
  "'use strict';",
  "const alpha = require('./alpha');",
  'function betaEntry() { return alpha.sharedThing(2); }',
  'module.exports = betaEntry;',
].join('\n'));

fs.writeFileSync(path.join(root, 'assets', 'vendor', 'huge.js'), [
  'function vendorOnly() { return 1; }',
].join('\n'));

(async () => {
  const scan = repomap.scanFile(path.join(root, 'src', 'beta.js'));
  assert.ok(scan, 'beta.js should be scannable');
  assert.ok(scan.imports.some(x => x.spec === './alpha'), 'relative require must be captured');

  const built = repomap.build(root, { files: [
    path.join(root, 'src', 'alpha.js'),
    path.join(root, 'src', 'beta.js'),
  ], query: 'sharedThing betaEntry' });
  assert.strictEqual(built.edges, 1, 'one relative import edge expected');
  assert.ok(built.rows.some(x => x.rel === 'src/alpha.js'));
  assert.ok(built.rows[0].score > 0, 'query/ref frequency must produce a score');

  const settings = Object.assign({}, DEFAULTS, { toolOutputCap: 0, readCapMb: 32 });
  const result = await projectIndex.run({ path: '.', max_files: 0, budget_chars: 900, focus: 'sharedThing' }, { workspace: root, settings });
  assert.ok(result.ok, 'project_index should succeed');
  assert.ok(result.output.includes('Repo Map'), 'must render repo map');
  assert.ok(result.output.includes('导入边'), 'must expose import-edge count');
  assert.ok(result.output.includes('src/alpha.js'), 'relevant file must be present');
  assert.ok(!result.output.includes('assets/vendor/huge.js'), 'vendor assets must be excluded');
  assert.ok(result.edges >= 1, 'edges must be surfaced');

  const fallback = await projectIndex.run({ path: '.', max_files: 0, focus: 'sharedThing' }, { workspace: root, settings, userText: '请生成 Repo Map，budget_chars=600' });
  assert.ok(fallback.budget === 600, 'explicit budget_chars in user turn must be honored even when the model omits the arg');
  assert.ok(fallback.output.includes('预算：600 字符'), 'the reported budget must be the total the user asked for, not the residual map budget');

  fs.rmSync(root, { recursive: true, force: true });
  console.log('repo map checks passed');
})().catch(e => {
  try { fs.rmSync(root, { recursive: true, force: true }); } catch (_) {}
  console.error(e);
  process.exit(1);
});
