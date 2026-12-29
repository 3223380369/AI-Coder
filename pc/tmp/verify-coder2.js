'use strict';
// 验证单文件小任务能否自动验收通过：产出唯一入口文件后，应自动 run 一次。
const fs = require('fs');
const path = require('path');

const settings = JSON.parse(fs.readFileSync(path.join(process.env.APPDATA, 'AICoder', 'settings.json'), 'utf8'));
const ws = 'D:\\codeagent\\tmp\\coder-verify2';
fs.mkdirSync(ws, { recursive: true });
const codeTask = require('../tools/code_task');
let mainCalls = 0;

const ctx = {
  complete: async () => { mainCalls++; throw new Error('回落到主模型了'); },
  base: 'http://127.0.0.1:9',
  settings,
  workspace: ws,
  userText: '验证单文件自动验收',
  signal: null,
};

(async () => {
  const t0 = Date.now();
  const r = await codeTask.run({
    task: '在工作区创建 count.py：依次打印 1 到 10，每个数字一行。只创建一个文件。',
    files: [],
    apply: true,
    review: false,
  }, ctx);
  console.log(JSON.stringify({
    ok: r.ok,
    ms: Date.now() - t0,
    mainModelFallbackCalls: mainCalls,
    output: String(r.output || '').slice(0, 2500),
    files: fs.readdirSync(ws),
  }, null, 2));
  process.exit(0);
})().catch(e => { console.log(JSON.stringify({ fatal: String((e && e.message) || e), mainModelFallbackCalls: mainCalls })); process.exit(1); });
