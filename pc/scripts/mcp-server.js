#!/usr/bin/env node
'use strict';

// 极简 MCP Server（stdio）：把 deep_research 暴露给其他 Agent/客户端。
// 复用桌面版的设置、检索链和研究报告落盘；模型走本机 llama.cpp 的 OpenAI 兼容接口。
const fs = require('fs');
const os = require('os');
const path = require('path');
const research = require('../core/research');
const deepResearch = require('../tools/deep_research');

function dataDir() {
  if (process.env.AICODER_DATA) return process.env.AICODER_DATA;
  return path.join(process.env.APPDATA || path.join(os.homedir(), '.config'), 'AICoder');
}

function loadSettings() {
  const p = process.env.AICODER_SETTINGS_PATH || path.join(dataDir(), 'settings.json');
  try { return JSON.parse(fs.readFileSync(p, 'utf8')); } catch (_) { return {}; }
}

const settings = loadSettings();
const modelBase = String(process.env.AICODER_MODEL_BASE || ('http://127.0.0.1:' + (settings.modelPort || 18080))).replace(/\/+$/, '');

async function complete(base, messages, overrides) {
  const body = {
    model: process.env.AICODER_MODEL_NAME || 'local-model',
    messages,
    temperature: (overrides && overrides.temperature != null) ? overrides.temperature : (settings.temperature != null ? settings.temperature : 0.3),
    max_tokens: Math.round((overrides && overrides.maxTokens) || settings.maxTokens || 1024),
    stream: false,
  };
  const res = await fetch(String(base || modelBase) + '/v1/chat/completions', {
    method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body),
    signal: AbortSignal.timeout(Number(process.env.AICODER_TIMEOUT_MS) || 180000),
  });
  if (!res.ok) throw new Error('模型接口 HTTP ' + res.status);
  const data = await res.json();
  return String((data.choices && data.choices[0] && data.choices[0].message && data.choices[0].message.content) || '');
}

async function fetchText(url, maxChars, headers) {
  const res = await fetch(url, {
    headers: Object.assign({ 'User-Agent': research.UA, Accept: 'text/html,application/xhtml+xml' }, headers || {}),
    signal: AbortSignal.timeout(Number(process.env.AICODER_FETCH_TIMEOUT_MS) || 25000),
  });
  const text = await res.text();
  return maxChars ? text.slice(0, Number(maxChars) * 4) : text;
}

const TOOLS = [{
  name: 'deep_research',
  description: '多子问题并行检索 + 缺口补搜 + 本地知识库 [Ln] + 引用校验 + 批判复核，返回带来源编号的答案和 Markdown/JSON 报告路径。',
  inputSchema: {
    type: 'object',
    properties: {
      question: { type: 'string', description: '研究问题' },
      depth: { type: 'integer', minimum: 0, description: '子问题数；0/省略按机器能力和设置自动推荐' },
      max_sources: { type: 'integer', minimum: 0, description: '每个子问题的来源数；0/省略自动' },
      critic_rounds: { type: 'integer', minimum: 0, description: '批判复核轮数；0 关闭' },
      kb_results: { type: 'integer', minimum: 0, description: '本地知识库证据条数；0 自动' },
    },
    required: ['question'],
  },
}];

async function callTool(name, args) {
  if (name !== 'deep_research') throw new Error('未知工具：' + name);
  const result = await deepResearch.run(args || {}, {
    base: modelBase, settings, fetchText, complete, signal: null,
    reportDir: process.env.AICODER_REPORT_DIR || path.join(dataDir(), 'research'),
  });
  const text = String(result.output || '') + (result.report ? '\n\n报告：' + result.report.md + '\nJSON：' + result.report.json : '');
  return { content: [{ type: 'text', text }], isError: !result.ok };
}

function send(msg) { process.stdout.write(JSON.stringify(msg) + '\n'); }

function handle(msg) {
  const id = msg.id;
  const method = msg.method;
  if (method === 'initialize') {
    send({ jsonrpc: '2.0', id, result: {
      protocolVersion: (msg.params && msg.params.protocolVersion) || '2024-11-05',
      capabilities: { tools: {} },
      serverInfo: { name: 'ai-coder-deep-research', version: '0.1.85' },
    } });
    return;
  }
  if (method === 'notifications/initialized' || method === 'notifications/cancelled') return;
  if (method === 'ping') { send({ jsonrpc: '2.0', id, result: {} }); return; }
  if (method === 'tools/list') { send({ jsonrpc: '2.0', id, result: { tools: TOOLS } }); return; }
  if (method === 'tools/call') {
    callTool(msg.params && msg.params.name, (msg.params && msg.params.arguments) || {})
      .then(r => send({ jsonrpc: '2.0', id, result: r }))
      .catch(e => send({ jsonrpc: '2.0', id, result: { content: [{ type: 'text', text: 'deep_research 失败：' + e.message }], isError: true } }));
    return;
  }
  send({ jsonrpc: '2.0', id, error: { code: -32601, message: 'Unknown method: ' + method } });
}

let buffer = '';
process.stdin.setEncoding('utf8');
process.stdin.on('data', chunk => {
  buffer += chunk;
  const lines = buffer.split('\n');
  buffer = lines.pop();
  for (const line of lines) {
    const s = line.trim();
    if (!s) continue;
    try { handle(JSON.parse(s)); } catch (e) { send({ jsonrpc: '2.0', id: null, error: { code: -32700, message: 'Parse error: ' + e.message } }); }
  }
});
