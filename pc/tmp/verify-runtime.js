'use strict';
// 真实调用补齐运行时工具：先只探测，看它报什么。
const fs = require('fs');
const path = require('path');
const settings = JSON.parse(fs.readFileSync(path.join(process.env.APPDATA, 'AICoder', 'settings.json'), 'utf8'));
const tool = require('../tools/runtime_bootstrap');
const ws = 'D:\\codeagent\\tmp\\rt-verify';
fs.mkdirSync(ws, { recursive: true });

(async () => {
  const want = process.argv[2] || 'python';
  const url = process.argv[3] || '';
  const args = { name: want };
  if (url) args.url = url;
  const t0 = Date.now();
  const r = await tool.run(args, { settings, workspace: ws, userText: '', base: '', complete: null });
  console.log(JSON.stringify({ ok: r.ok, ms: Date.now() - t0, output: String(r.output || '') }, null, 2));
  process.exit(0);
})().catch(e => { console.log(JSON.stringify({ fatal: String((e && e.message) || e) })); process.exit(1); });
