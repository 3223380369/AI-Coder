'use strict';

// MCP 客户端：支持本机进程（stdio）和 HTTP 端点（Streamable HTTP）两种传输。
// 不强行内置任何服务器；配置为空时完全不起进程、不发请求。协议按 MCP 的 JSON-RPC 处理。
const { spawn } = require('child_process');
const path = require('path');
const { createHttpSession } = require('./mcp-http');

// 自报版本直接取 package.json，避免每次升级都要在代码里改一遍字符串
function appVersion() {
  try { return String(require('../package.json').version || ''); } catch (_) { return ''; }
}

const sessions = new Map();

// 判断配置项走哪种传输：写了 url 就是 HTTP，否则按本机命令处理。
function transportOf(x) {
  const url = String((x && (x.url || x.endpoint)) || '').trim();
  return url ? 'http' : 'stdio';
}

// Windows 上 shell:true 会把带空格的绝对路径拆成多段（C:\Users\...\Doubao\User）。
// 绝对 .exe 直接 CreateProcess 最稳；只有 .cmd/.bat 或 PATH 里的裸命令才需要 shell。
function needsShell(command) {
  if (process.platform !== 'win32') return false;
  const cmd = String(command || '').trim();
  if (/\.(cmd|bat)$/i.test(cmd)) return true;
  if (path.isAbsolute(cmd)) return false;
  return true;
}

function parseServers(raw) {
  const s = String(raw || '').trim();
  if (!s) return [];
  let v;
  try { v = JSON.parse(s); } catch (e) { throw new Error('MCP 服务器配置不是合法 JSON：' + e.message); }
  const list = Array.isArray(v) ? v : (v && Array.isArray(v.servers) ? v.servers : (v && typeof v === 'object' ? Object.keys(v).map(name => Object.assign({ name }, v[name])) : []));
  return list.map((x, i) => {
    if (!x || typeof x !== 'object') throw new Error('MCP 服务器第 ' + (i + 1) + ' 项不是对象');
    const name = String(x.name || x.id || ('server-' + (i + 1))).trim();
    const transport = transportOf(x);
    const url = String((x.url || x.endpoint) || '').trim();
    const command = String(x.command || '').trim();
    if (!name) throw new Error('MCP 服务器第 ' + (i + 1) + ' 项缺少 name');
    if (transport === 'http') {
      if (!/^https?:\/\//i.test(url)) throw new Error('MCP 服务器「' + name + '」的地址必须以 http:// 或 https:// 开头');
      const headers = x.headers && typeof x.headers === 'object' ? x.headers : {};
      // 请求头只能放英文字符：中文/emoji 会被网络层直接拒绝（报 ByteString 之类的错），
      // 与其让人对着英文报错发懵，不如在这里说清楚是哪一个头。
      for (const k of Object.keys(headers)) {
        if (!/^[A-Za-z0-9!#$%&'*+\-.^_`|~]+$/.test(k)) {
          throw new Error('MCP 服务器「' + name + '」的请求头名字「' + k + '」只能用英文字母、数字和 - _ 这类符号');
        }
        const v = String(headers[k] == null ? '' : headers[k]);
        // eslint-disable-next-line no-control-regex
        if (/[^\x20-\x7E]/.test(v)) {
          throw new Error('MCP 服务器「' + name + '」的请求头「' + k + '」里有中文或其他非英文字符，请求头只能放英文字符；令牌请用英文/数字版本');
        }
      }
      return { name, transport, url, headers };
    }
    if (!command) throw new Error('MCP 服务器第 ' + (i + 1) + ' 项缺少 command（或改成写 url 走 HTTP）');
    return {
      name,
      transport,
      command,
      args: Array.isArray(x.args) ? x.args.map(String) : [],
      env: x.env && typeof x.env === 'object' ? x.env : {},
      cwd: String(x.cwd || '').trim(),
    };
  });
}

function keyOf(server, timeoutSec) {
  if (server.transport === 'http') {
    return JSON.stringify([server.name, 'http', server.url, server.headers, timeoutSec]);
  }
  return JSON.stringify([server.name, server.command, server.args, server.cwd, server.env, timeoutSec]);
}

function createSession(server, timeoutSec) {
  const timeoutMs = Math.max(1000, Number(timeoutSec) * 1000);
  return new Promise((resolve, reject) => {
    let proc;
    try {
      proc = spawn(server.command, server.args, {
        cwd: server.cwd || undefined,
        env: Object.assign({}, process.env, server.env),
        windowsHide: true,
        shell: needsShell(server.command),
        stdio: ['pipe', 'pipe', 'pipe'],
      });
    } catch (e) { reject(e); return; }
    const pending = new Map();
    let seq = 0;
    let buf = '';
    let stderr = '';
    let closed = false;
    const failAll = (err) => {
      for (const [, p] of pending) { clearTimeout(p.timer); p.reject(err); }
      pending.clear();
    };
    const onData = (chunk) => {
      buf += chunk.toString('utf8');
      let idx;
      while ((idx = buf.indexOf('\n')) >= 0) {
        const line = buf.slice(0, idx).trim();
        buf = buf.slice(idx + 1);
        if (!line) continue;
        let msg;
        try { msg = JSON.parse(line); } catch (_) { continue; }
        if (msg && msg.id != null && pending.has(msg.id)) {
          const p = pending.get(msg.id);
          pending.delete(msg.id);
          clearTimeout(p.timer);
          if (msg.error) p.reject(new Error(msg.error.message || JSON.stringify(msg.error)));
          else p.resolve(msg.result);
        }
      }
    };
    proc.stdout.on('data', onData);
    proc.stderr.on('data', d => { stderr = (stderr + d.toString('utf8')).slice(-4000); });
    proc.on('error', (e) => { closed = true; failAll(e); reject(e); });
    proc.on('exit', (code) => {
      closed = true;
      failAll(new Error('MCP 服务器 ' + server.name + ' 已退出（' + code + '）' + (stderr ? '：' + stderr.slice(-500) : '')));
    });
    const rpc = (method, params) => new Promise((res, rej) => {
      if (closed) { rej(new Error('MCP 服务器已关闭')); return; }
      const id = ++seq;
      const timer = setTimeout(() => {
        pending.delete(id);
        rej(new Error('MCP 请求超时：' + method + '（' + Math.round(timeoutMs / 1000) + 's）'));
      }, timeoutMs);
      pending.set(id, { resolve: res, reject: rej, timer });
      try {
        proc.stdin.write(JSON.stringify({ jsonrpc: '2.0', id, method, params: params || {} }) + '\n');
      } catch (e) {
        clearTimeout(timer); pending.delete(id); rej(e);
      }
    });
    const notify = (method, params) => {
      try { proc.stdin.write(JSON.stringify({ jsonrpc: '2.0', method, params: params || {} }) + '\n'); } catch (_) {}
    };
    const session = { server, proc, rpc, notify, stderr: () => stderr, close: () => { try { proc.kill(); } catch (_) {} }, get closed() { return closed; } };
    resolve(session);
  });
}

async function getSession(server, timeoutSec) {
  const key = keyOf(server, timeoutSec);
  if (sessions.has(key)) {
    const old = sessions.get(key);
    if (!old.closed) return old;
    sessions.delete(key);
  }
  if (server.transport === 'http') {
    const session = createHttpSession(server, timeoutSec);
    sessions.set(key, session);
    try {
      await session.rpc('initialize', {
        protocolVersion: '2025-03-26',
        capabilities: {},
        clientInfo: { name: 'AI码匠', version: appVersion() },
      });
      session.notify('notifications/initialized', {});
    } catch (e) {
      try { await session.close(); } catch (_) {}
      sessions.delete(key);
      throw e;
    }
    return session;
  }
  const session = await createSession(server, timeoutSec);
  sessions.set(key, session);
  try {
    await session.rpc('initialize', {
      protocolVersion: '2024-11-05',
      capabilities: {},
      clientInfo: { name: 'AI码匠', version: '0.1.71' },
    });
    session.notify('notifications/initialized', {});
  } catch (e) {
    session.close();
    sessions.delete(key);
    throw e;
  }
  return session;
}

async function list(settings) {
  const servers = parseServers(settings && settings.mcpServers);
  const timeoutSec = Math.max(1, Number(settings && settings.mcpTimeoutSec) || 300);
  const out = [];
  for (const server of servers) {
    try {
      const session = await getSession(server, timeoutSec);
      const r = await session.rpc('tools/list', {});
      const tools = Array.isArray(r && r.tools) ? r.tools : [];
      out.push({ server: server.name, transport: server.transport, ok: true, tools: tools.map(t => ({ name: String(t.name || ''), description: String(t.description || ''), inputSchema: t.inputSchema || { type: 'object', properties: {} } })) });
    } catch (e) {
      out.push({ server: server.name, transport: server.transport, ok: false, error: e.message, tools: [] });
    }
  }
  return out;
}

async function call(settings, serverName, toolName, args) {
  const servers = parseServers(settings && settings.mcpServers);
  const timeoutSec = Math.max(1, Number(settings && settings.mcpTimeoutSec) || 300);
  const server = servers.find(s => s.name === String(serverName || ''));
  if (!server) throw new Error('没有找到 MCP 服务器：' + serverName);
  const session = await getSession(server, timeoutSec);
  return session.rpc('tools/call', { name: String(toolName || ''), arguments: args && typeof args === 'object' ? args : {} });
}

function stopAll() {
  for (const [, s] of sessions) {
    try {
      const r = s.close();
      if (r && typeof r.catch === 'function') r.catch(() => {});
    } catch (_) {}
  }
  sessions.clear();
}

module.exports = { parseServers, list, call, stopAll };
