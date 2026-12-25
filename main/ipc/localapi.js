'use strict';

// 本地 OpenAI 兼容接口。
// 原来这一整块（起服务、鉴权、转发、流式回传）挤在主进程入口文件里近百行，
// 和窗口、菜单、备份这些逻辑混在一起。搬到独立模块后，主进程只负责把依赖传进来。

const http = require('http');

// 请求本身不合法（缺字段、JSON 坏了、体积超限）走 400，别混成服务器故障。
function badRequest(msg) {
  const e = new Error(msg);
  e.statusCode = 400;
  return e;
}

function registerLocalApiIpc(deps) {
  const { ipcMain, store, engineRegistry, thinking, models } = deps;
  const getServer = deps.getServer;
  const setServer = deps.setServer;
  const chatBaseOf = deps.chatBase;
  const ensureChat = deps.ensureChat;
  const engineSnapshot = deps.engineSnapshot;
  const chatSvcOf = deps.getChatSvc;

  ipcMain.handle('localapi:start', async () => {
    if (getServer()) return { ok: true, port: store.getSettings().apiPort, host: store.getSettings().apiHost };
    const s = store.getSettings();
    const port = Number(s.apiPort) || 11434;
    const host = s.apiHost || '127.0.0.1';
    // 只在本机回环监听时允许空令牌；一旦对局域网或全网开放，必须强制令牌。
    // 以前只要令牌为空就整段跳过校验，等于把模型接口公开给同网段的任何设备。
    const loopbackOnly = /^(127\.0\.0\.1|localhost|::1|\[::1\])$/i.test(String(host || '').trim());
    if (!String(store.getSettings().apiToken || '').trim() && !loopbackOnly) {
      let autoToken = '';
      try { autoToken = require('crypto').randomBytes(16).toString('hex'); } catch (_) { autoToken = String(Date.now()) + Math.random().toString(36).slice(2); }
      try { store.saveSettings({ apiToken: autoToken }); } catch (_) {}
    }
    const srv = http.createServer(async (req, res) => {
      const cors = {
        'Access-Control-Allow-Origin': '*',
        'Access-Control-Allow-Headers': 'Authorization, Content-Type',
        'Access-Control-Allow-Methods': 'GET, POST, OPTIONS',
      };
      for (const [k, v] of Object.entries(cors)) res.setHeader(k, v);
      if (req.method === 'OPTIONS') { res.statusCode = 204; res.end(); return; }
      const token = String(store.getSettings().apiToken || '').trim();
      const deny = (msg) => {
        res.statusCode = 401; res.setHeader('Content-Type', 'application/json');
        res.end(JSON.stringify({ error: { message: msg, type: 'invalid_request_error' } }));
      };
      if (!token) {
        // 对外监听却没有令牌：一律拒绝，不许再“没设令牌就放行”。
        if (!loopbackOnly) return deny('本接口正在对局域网或全网开放，但没有设置访问令牌，已拒绝请求；请在设置里填写令牌。');
      } else if (req.headers.authorization !== 'Bearer ' + token) {
        return deny('Invalid API token');
      }
      try {
        if (req.url === '/health') {
          const svc = chatSvcOf();
          res.setHeader('Content-Type', 'application/json');
          res.end(JSON.stringify({ ok: true, model: svc ? svc.info() : null })); return;
        }
        if (req.url === '/v1/models' && req.method === 'GET') {
          const active = engineSnapshot().active;
          const m = active.model || 'local';
          res.setHeader('Content-Type', 'application/json');
          res.end(JSON.stringify({ object: 'list', data: [{ id: m, object: 'model', owned_by: active.label || 'AI码匠', created: Math.floor(((chatSvcOf() && chatSvcOf().startedAt) || Date.now()) / 1000) }] })); return;
        }
        if (req.url === '/v1/chat/completions' && req.method === 'POST') {
          let raw = '';
          for await (const chunk of req) { raw += chunk; if (raw.length > 2 * 1024 * 1024) throw badRequest('请求体超过 2MB'); }
          let body = {};
          try { body = JSON.parse(raw || '{}'); } catch (_) { throw badRequest('请求体不是合法 JSON'); }
          if (!body.messages || !Array.isArray(body.messages)) throw badRequest('缺少 messages');
          const st = store.getSettings();
          let target = engineRegistry.requestTarget(st, { localBase: chatBaseOf() });
          if (!target.base) {
            await ensureChat();
            target = engineRegistry.requestTarget(st, { localBase: chatBaseOf() });
          }
          if (!target.base || !target.url) throw new Error('模型没有加载');
          const remote = target.remote;
          const upstream = Object.assign({}, body, {
            model: target.model,
            stream: !!body.stream,
            max_tokens: Number(body.max_tokens) > 0 ? Number(body.max_tokens) : undefined,
          });
          if (!upstream.chat_template_kwargs) {
            const th = thinking.resolve(st, remote ? thinking.classify({ name: st.remoteModel }) : models.thinkingFor(st.chatModel), {
              ctx: st.ctx, backend: models.backendInfo(),
            });
            if (th.requestKwargs) upstream.chat_template_kwargs = th.requestKwargs;
            if (remote && th.profile.supportsEffort && th.effort !== 'default') upstream.reasoning_effort = th.effort;
          }
          if (!upstream.max_tokens) delete upstream.max_tokens;
          const r = await fetch(target.url, {
            method: 'POST', headers: target.headers, body: JSON.stringify(upstream),
          });
          if (!r.ok) {
            const t = await r.text().catch(() => '');
            res.statusCode = r.status; res.setHeader('Content-Type', 'application/json');
            res.end(JSON.stringify({ error: { message: t || ('HTTP ' + r.status), type: 'upstream_error' } })); return;
          }
          if (body.stream) {
            res.setHeader('Content-Type', 'text/event-stream; charset=utf-8');
            res.setHeader('Cache-Control', 'no-cache');
            res.setHeader('Connection', 'keep-alive');
            const reader = r.body.getReader();
            const dec = new TextDecoder();
            while (true) {
              const { done, value } = await reader.read();
              if (done) break;
              res.write(dec.decode(value, { stream: true }));
            }
            res.end(); return;
          }
          res.setHeader('Content-Type', 'application/json');
          res.end(await r.text());
          return;
        }
        res.statusCode = 404; res.setHeader('Content-Type', 'application/json');
        res.end(JSON.stringify({ error: { message: 'not found' } }));
      } catch (err) {
        // 请求本身不合法应当是 400，不是服务器出错；只有真异常才是 500。
        const code = Number(err && err.statusCode) || 500;
        res.statusCode = code; res.setHeader('Content-Type', 'application/json');
        res.end(JSON.stringify({ error: { message: err.message, type: code === 400 ? 'invalid_request_error' : 'server_error' } }));
      }
    });
    setServer(srv);
    await new Promise((resolve, reject) => {
      srv.once('error', reject);
      srv.listen(port, host, resolve);
    }).catch((err) => {
      try { srv.close(); } catch (_) {}
      setServer(null);
      throw err;
    });
    return { ok: true, port, host };
  });

  ipcMain.handle('localapi:stop', async () => {
    const srv = getServer();
    if (srv) await new Promise(r => srv.close(r));
    setServer(null); return true;
  });
}

module.exports = { registerLocalApiIpc };
