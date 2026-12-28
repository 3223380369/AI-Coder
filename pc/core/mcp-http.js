'use strict';

// MCP 的 HTTP 传输（Streamable HTTP）：一个端点，POST 进去，回来的可能是
// 普通 JSON，也可能是一条事件流（SSE）。会话标识放在响应头里，后续请求带着它。
// 只做客户端需要的最小集合：initialize、tools/list、tools/call、通知。
//
// 不在这里管审批与权限，那些在 mcp-guard 里做；这里只保证协议层能连上、能收发、能报错。

function mergeHeaders(server) {
  const h = Object.assign({
    'content-type': 'application/json',
    accept: 'application/json, text/event-stream',
  }, server.headers || {});
  return h;
}

async function readSseFor(res, wantId, timeoutMsg) {
  const reader = res.body.getReader();
  const dec = new TextDecoder('utf-8');
  let buf = '';
  try {
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      buf += dec.decode(value, { stream: true });
      let idx;
      while ((idx = buf.indexOf('\n')) >= 0) {
        const line = buf.slice(0, idx).replace(/\r$/, '');
        buf = buf.slice(idx + 1);
        if (!line.startsWith('data:')) continue;
        const payload = line.slice(5).trim();
        if (!payload || payload === '[DONE]') continue;
        let msg;
        try { msg = JSON.parse(payload); } catch (_) { continue; }
        if (msg && msg.id != null && String(msg.id) === String(wantId)) {
          if (msg.error) throw new Error(msg.error.message || JSON.stringify(msg.error));
          return msg.result;
        }
      }
    }
  } finally {
    try { reader.cancel(); } catch (_) {}
  }
  throw new Error(timeoutMsg || '事件流结束前没有拿到对应的响应');
}

function createHttpSession(server, timeoutSec) {
  const timeoutMs = Math.max(1000, Number(timeoutSec) * 1000);
  let sessionId = '';
  let seq = 0;
  let closed = false;
  let chain = Promise.resolve();

  async function post(payload, expectResponse) {
    if (closed) throw new Error('MCP 会话已关闭');
    const ctrl = new AbortController();
    const timer = setTimeout(() => ctrl.abort(), timeoutMs);
    const headers = mergeHeaders(server);
    if (sessionId) headers['mcp-session-id'] = sessionId;
    try {
      const res = await fetch(server.url, {
        method: 'POST',
        headers,
        body: JSON.stringify(payload),
        signal: ctrl.signal,
      });
      const sid = res.headers.get('mcp-session-id');
      if (sid) sessionId = sid;
      if (!res.ok) {
        const t = await res.text().catch(() => '');
        throw new Error('MCP 服务返回 ' + res.status + (t ? '：' + t.slice(0, 400) : ''));
      }
      if (!expectResponse) {
        try { await res.text(); } catch (_) {}
        return null;
      }
      const ct = String(res.headers.get('content-type') || '');
      if (ct.includes('text/event-stream')) return await readSseFor(res, payload.id, 'MCP 事件流里没有本次请求的响应');
      const txt = await res.text();
      if (!txt.trim()) return null;
      let msg;
      try { msg = JSON.parse(txt); } catch (e) {
        throw new Error('MCP 返回的不是合法 JSON：' + txt.slice(0, 200));
      }
      if (Array.isArray(msg)) {
        // 有些实现会把响应包成数组，取第一条带 id 的
        const hit = msg.find(m => m && m.id != null && String(m.id) === String(payload.id));
        if (hit) {
          if (hit.error) throw new Error(hit.error.message || JSON.stringify(hit.error));
          return hit.result;
        }
        return null;
      }
      if (msg.error) throw new Error(msg.error.message || JSON.stringify(msg.error));
      return msg.result;
    } catch (e) {
      if (e && (e.name === 'AbortError' || /aborted/i.test(String(e.message)))) {
        throw new Error('MCP 请求超时（' + Math.round(timeoutMs / 1000) + 's）');
      }
      throw e;
    } finally {
      clearTimeout(timer);
    }
  }

  function rpc(method, params) {
    const run = () => {
      const id = ++seq;
      return post({ jsonrpc: '2.0', id, method, params: params || {} }, true);
    };
    // 同一个会话串行发：事件流的顺序和会话头都依赖“一次一个请求”。
    const p = chain.then(run, run);
    chain = p.then(() => {}, () => {});
    return p;
  }

  function notify(method, params) {
    const run = () => post({ jsonrpc: '2.0', method, params: params || {} }, false).catch(() => {});
    const p = chain.then(run, run);
    chain = p.then(() => {}, () => {});
    return p;
  }

  async function close() {
    if (closed) return;
    closed = true;
    // 注销只是礼貌动作：端点不做响应也不能卡住关闭流程。
    const ctrl = new AbortController();
    const timer = setTimeout(() => ctrl.abort(), Math.min(3000, timeoutMs));
    try {
      const headers = mergeHeaders(server);
      if (sessionId) headers['mcp-session-id'] = sessionId;
      await fetch(server.url, { method: 'DELETE', headers, signal: ctrl.signal });
    } catch (_) {
    } finally {
      clearTimeout(timer);
    }
  }

  return {
    server,
    transport: 'http',
    rpc,
    notify,
    close,
    stderr: () => '',
    get closed() { return closed; },
    get sessionId() { return sessionId; },
  };
}

module.exports = { createHttpSession };
