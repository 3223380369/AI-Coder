'use strict';
// 内联代码的相对路径：require('./src/x')、同目录数据文件必须按工作区根解析，而不是按临时片段目录。
const assert = require('assert');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { DEFAULTS } = require('../core/settings-schema');
const runCode = require('../tools/run_code');

const ws = fs.mkdtempSync(path.join(os.tmpdir(), 'rc-'));
fs.mkdirSync(path.join(ws, 'src'), { recursive: true });
fs.writeFileSync(path.join(ws, 'src', 'hello.js'), "module.exports = '工作区标记-OK';\n", 'utf8');
fs.writeFileSync(path.join(ws, 'data.txt'), '根目录数据-OK', 'utf8');
fs.writeFileSync(path.join(ws, 'mod.py'), 'VALUE = "python-标记-OK"\n', 'utf8');

const settings = Object.assign({}, DEFAULTS, {
  allowCodeExec: true,
  sandboxTrackChanges: true,
  codeTimeoutSec: 60,
});

function ctx() { return { workspace: ws, settings }; }

function leftovers() {
  return fs.readdirSync(ws).filter(n => n.startsWith('.aicoder-inline-'));
}

(async () => {
  // 1. Node：相对 require 按工作区根解析，且片段文件用完即删
  const js = await runCode.run({ lang: 'node', code: "console.log(require('./src/hello'));" }, ctx());
  assert(js.ok, 'node 内联执行失败：' + js.output);
  assert(/工作区标记-OK/.test(js.output), '相对 require 没按工作区根解析：' + js.output);
  assert.deepStrictEqual(leftovers(), [], '内联片段文件必须清理');
  assert(!(js.changed || []).some(x => /\.aicoder-inline-/.test(x && x.path ? x.path : x)), '临时片段不该出现在改动清单里');

  // 2. Node：读同目录数据文件
  const rd = await runCode.run({
    lang: 'node',
    code: "const fs=require('fs');console.log(fs.readFileSync('./data.txt','utf8'));",
  }, ctx());
  assert(rd.ok && /根目录数据-OK/.test(rd.output), '相对文件读取没落在工作区：' + rd.output);

  // 3. Python：同目录模块导入
  const py = await runCode.run({ lang: 'python', code: 'import mod\nprint(mod.VALUE)' }, ctx());
  if (!/not recognized|ENOENT|找不到/.test(py.output)) {
    assert(py.ok, 'python 内联执行失败：' + py.output);
    assert(/python-标记-OK/.test(py.output), 'python 同目录导入失败：' + py.output);
    assert.deepStrictEqual(leftovers(), [], 'python 片段文件必须清理');
  }

  // 4. 真正改工作区文件时，改动清单要保留，不能被过滤一并吞掉
  const write = await runCode.run({
    lang: 'node',
    code: "require('fs').writeFileSync('./made-by-code.txt','ok');console.log('done');",
  }, ctx());
  assert(write.ok, write.output);
  assert((write.changed || []).some(x => (x && x.path ? x.path : x) === 'made-by-code.txt'), '真实改动必须出现在清单里：' + JSON.stringify(write.changed));
  assert(fs.existsSync(path.join(ws, 'made-by-code.txt')));
  assert.deepStrictEqual(leftovers(), []);

  fs.rmSync(ws, { recursive: true, force: true });
  console.log('run-code-inline PASS');
})().catch(e => { console.error(e); process.exit(1); });
