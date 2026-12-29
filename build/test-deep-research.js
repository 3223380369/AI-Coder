'use strict';
// 真跑深度研究：接本机已起的模型服务与真实联网抓取。
const fs = require('fs');
const path = require('path');
const ROOT = 'D:/codeagent/pc';
const WS = 'D:/codeagent/smoke';

const base = Object.assign({}, require(path.join(ROOT, 'core', 'settings-schema')).DEFAULTS);
try { Object.assign(base, JSON.parse(fs.readFileSync(path.join(process.env.APPDATA || '', 'AICoder', 'settings.json'), 'utf8'))); } catch (e) {}
base.workspace = WS;
base.allowCodeExec = true;

const BASE = 'http://127.0.0.1:18080/v1';

async function complete(messages, opts) {
  const body = {
    model: 'local',
    messages,
    temperature: 0.3,
    max_tokens: (opts && opts.maxTokens) || 700,
    stream: false,
  };
  const r = await fetch(BASE + '/chat/completions', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
    signal: AbortSignal.timeout(300000),
  });
  const j = await r.json();
  const text = (j.choices && j.choices[0] && j.choices[0].message && j.choices[0].message.content) || '';
  return text;
}

async function fetchText(url, timeout, headers) {
  const r = await fetch(url, {
    headers: Object.assign({ 'User-Agent': 'Mozilla/5.0 AICoder' }, headers || {}),
    signal: AbortSignal.timeout(Number(timeout) || 15000),
    redirect: 'follow',
  });
  return await r.text();
}

const ctx = { workspace: WS, settings: base, base: BASE, complete, fetchText, runId: 'deep', reportDir: path.join(WS, '_out', 'research') };
const t0 = Date.now();
require(path.join(ROOT, 'tools', 'deep_research')).run({ question: '本地部署大模型时，量化格式怎么选比较合适？', max_rounds: 2 }, ctx).then(r => {
  const ms = Date.now() - t0;
  console.log((r.ok ? '成功  ' : '失败  ') + Math.round(ms / 1000) + ' 秒');
  console.log(String(r.output || '').slice(0, 3000));
  fs.writeFileSync(path.join(WS, 'deep-research-result.json'), JSON.stringify({ ok: !!r.ok, ms, output: String(r.output || ''), files: r.files || [] }, null, 2), 'utf8');
}).catch(e => console.log('抛异常：' + String((e && e.message) || e)));
