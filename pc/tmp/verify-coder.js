'use strict';
// 真实验证：代码子任务是否真的分派到 coder 专用模型（18087），而不是回落主模型。
// 故意给一个不可用的主模型地址和一个会抛错的 complete：一旦走主模型就会立刻失败。
const fs = require('fs');
const path = require('path');

const settings = JSON.parse(fs.readFileSync(path.join(process.env.APPDATA, 'AICoder', 'settings.json'), 'utf8'));
const ws = 'D:\\codeagent\\tmp\\coder-verify';
fs.mkdirSync(ws, { recursive: true });

const codeTask = require('../tools/code_task');
let mainCalls = 0;

const ctx = {
  complete: async () => { mainCalls++; throw new Error('回落到主模型了'); },
  base: 'http://127.0.0.1:9',
  settings,
  workspace: ws,
  userText: '验证代码子模型是否真被分派',
  signal: null,
};

(async () => {
  const t0 = Date.now();
  const r = await codeTask.run({
    task: '在工作区创建 hello_coder.js：定义一个函数 add(a,b) 返回两数之和，并在文件末尾打印 add(2,3) 的结果。只创建一个文件。',
    files: [],
    apply: true,
    review: false,
    verify: false,
  }, ctx);
  const files = [];
  for (const name of fs.readdirSync(ws)) {
    const p = path.join(ws, name);
    files.push({ name, size: fs.statSync(p).size, head: fs.readFileSync(p, 'utf8').slice(0, 400) });
  }
  console.log(JSON.stringify({
    ok: r.ok,
    ms: Date.now() - t0,
    mainModelFallbackCalls: mainCalls,
    coderModel: settings.coderModel,
    output: String(r.output || '').slice(0, 2000),
    files,
  }, null, 2));
  process.exit(0);
})().catch(e => {
  console.log(JSON.stringify({ fatal: String((e && e.message) || e), mainModelFallbackCalls: mainCalls }, null, 2));
  process.exit(1);
});
