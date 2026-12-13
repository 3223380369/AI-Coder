'use strict';

function headerObject(input) {
  const out = {};
  if (!input || typeof input !== 'object' || Array.isArray(input)) return out;
  for (const [k, v] of Object.entries(input)) {
    if (!/^[A-Za-z0-9!#$%&'*+.^_`|~-]+$/.test(k)) continue;
    out[String(k)] = String(v);
  }
  return out;
}

module.exports = {
  name: 'http_request',
  description: '发起一次通用 HTTP 请求（GET/POST/PUT/PATCH/DELETE/HEAD），可带请求头和 JSON/表单正文，返回状态码、响应头与正文。用于调用用户自己的 API、核对 Webhook 和验证 HTTP 服务，不代替网页搜索。',
  parameters: {
    type: 'object',
    properties: {
      url: { type: 'string', description: '完整的 http/https URL' },
      method: { type: 'string', description: 'GET/POST/PUT/PATCH/DELETE/HEAD，默认 GET' },
      headers: { type: 'object', description: '请求头键值对' },
      body: { type: 'string', description: '请求正文；JSON 请传序列化后的字符串' },
      timeout_ms: { type: 'integer', description: '超时毫秒，默认 30000' },
      max_bytes: { type: 'integer', description: '最多返回正文字节，默认 2000000' },
      follow_redirects: { type: 'boolean', description: '是否自动跟随重定向，默认 false' },
    },
    required: ['url'],
  },
  async run(args) {
    const url = String(args.url || '').trim();
    if (!/^https?:\/\//i.test(url)) return { ok: false, output: '只支持 http/https URL' };
    const method = String(args.method || 'GET').toUpperCase();
    if (!['GET', 'POST', 'PUT', 'PATCH', 'DELETE', 'HEAD'].includes(method)) {
      return { ok: false, output: '不支持的 method：' + method };
    }
    const headers = headerObject(args.headers);
    const timeout = Math.max(1000, Math.min(180000, Number(args.timeout_ms) || 30000));
    const maxBytes = Math.max(1000, Math.min(64 * 1024 * 1024, Number(args.max_bytes) || 2000000));
    const hasBody = method !== 'GET' && method !== 'HEAD' && args.body != null;
    try {
      const res = await fetch(url, {
        method,
        headers,
        body: hasBody ? String(args.body) : undefined,
        redirect: args.follow_redirects === true ? 'follow' : 'manual',
        signal: AbortSignal.timeout(timeout),
      });
      const buf = Buffer.from(await res.arrayBuffer());
      const shown = buf.slice(0, maxBytes);
      const type = String(res.headers.get('content-type') || '');
      const textLike = /json|text|xml|javascript|html|csv|x-www-form-urlencoded/i.test(type) || !type;
      const lines = [
        'HTTP ' + res.status + ' ' + (res.statusText || ''),
        'URL: ' + res.url,
        'Content-Type: ' + (type || '(无)'),
        'Content-Length: ' + (res.headers.get('content-length') || buf.length),
        '返回字节: ' + buf.length,
      ];
      const loc = res.headers.get('location');
      if (loc) lines.push('Location: ' + loc);
      const selected = ['server', 'x-github-request-id', 'x-ratelimit-limit', 'x-ratelimit-remaining', 'retry-after', 'cache-control'];
      for (const k of selected) {
        const v = res.headers.get(k);
        if (v) lines.push(k + ': ' + v);
      }
      if (!textLike) {
        lines.push('正文: 非文本响应，已省略；如需保存请用 download_file');
      } else {
        lines.push('正文:\n' + shown.toString('utf8') + (buf.length > shown.length ? '\n…（已截断 ' + (buf.length - shown.length) + ' 字节）' : ''));
      }
      return { ok: res.status < 400, output: lines.join('\n') };
    } catch (e) {
      return { ok: false, output: 'HTTP 请求失败：' + e.message };
    }
  },
};
