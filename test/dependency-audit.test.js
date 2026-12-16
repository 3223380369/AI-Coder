'use strict';

const assert = require('assert');
const fs = require('fs');
const os = require('os');
const path = require('path');
const audit = require('../tools/dependency_audit');

const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'aicoder-dep-'));
fs.writeFileSync(path.join(dir, 'package.json'), JSON.stringify({
  name: 'dep-fixture',
  dependencies: { lodash: '^4.17.20', 'git-dep': 'git+https://example.com/x.git', 'ws-dep': 'workspace:*' },
  devDependencies: { typescript: '~5.6.3' },
}), 'utf8');

const { deps } = audit._collect(dir);
const names = deps.map(d => d.name).sort();
assert.deepStrictEqual(names, ['lodash', 'typescript'], '只应收集可查询的 registry 依赖：' + names.join(','));
assert.strictEqual(deps.find(d => d.name === 'lodash').version, '4.17.20', '^ 前缀必须去掉');
assert.strictEqual(deps.find(d => d.name === 'typescript').version, '5.6.3', '~ 前缀必须去掉');
assert.strictEqual(deps.find(d => d.name === 'typescript').dev, true, 'devDependencies 必须标记 dev');

fs.rmSync(dir, { recursive: true, force: true });
console.log('dependency audit checks passed');
