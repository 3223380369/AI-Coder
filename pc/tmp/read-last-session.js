'use strict';
// 读出最近一次会话里工具结果的完整文本，确认为什么代码子任务自评未通过。
const fs = require('fs');
const path = require('path');
const dir = path.join(process.env.APPDATA, 'AICoder', 'sessions');
const files = fs.readdirSync(dir)
  .filter(f => f.endsWith('.json') && f !== 'index.json' && !f.includes('trash'))
  .map(f => ({ f, m: fs.statSync(path.join(dir, f)).mtimeMs }))
  .sort((a, b) => b.m - a.m);
const cur = files[0];
const msgs = JSON.parse(fs.readFileSync(path.join(dir, cur.f), 'utf8'));
const tail = msgs.slice(-4).map(m => ({
  role: m.role,
  text: String(m.text || m.content || '').slice(0, 1200),
  tools: Array.isArray(m.tools) ? m.tools.map(t => ({ name: t.name || t.tool, ok: t.ok, out: String(t.output || '').slice(0, 700) })) : undefined,
}));
console.log(JSON.stringify({ file: cur.f, total: msgs.length, tail }, null, 2));
