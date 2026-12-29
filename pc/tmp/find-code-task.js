'use strict';
// 在所有会话里找最近一次 code_task 的完整结果，用于确认自评失败的真实原因。
const fs = require('fs');
const path = require('path');
const dir = path.join(process.env.APPDATA, 'AICoder', 'sessions');
const files = fs.readdirSync(dir).filter(f => f.endsWith('.json') && f !== 'index.json');
let best = null;
for (const f of files) {
  let msgs = [];
  try { msgs = JSON.parse(fs.readFileSync(path.join(dir, f), 'utf8')); } catch (_) { continue; }
  if (!Array.isArray(msgs)) continue;
  for (const m of msgs) {
    for (const t of (Array.isArray(m.tools) ? m.tools : [])) {
      const name = t.name || t.tool;
      if (name !== 'code_task') continue;
      const ts = Number(t.at || t.ts || 0) || fs.statSync(path.join(dir, f)).mtimeMs;
      if (!best || ts > best.ts) best = { ts, file: f, name, ok: t.ok, output: String(t.output || t.error || '') };
    }
  }
}
if (!best) console.log(JSON.stringify({ found: false }));
else console.log(JSON.stringify({ found: true, file: best.file, ok: best.ok, len: best.output.length, output: best.output.slice(0, 3000) }, null, 2));
