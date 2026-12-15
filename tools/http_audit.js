'use strict';

module.exports = {
  name: 'http_audit',
  description: '被动检查一个网站的 HTTP 安全配置：HSTS、CSP、X-Frame-Options、X-Content-Type-Options、Referrer-Policy、Cookie 属性、CORS、服务端版本泄露、HTTP 跳转。只发普通 GET，不做注入/爆破/端口扫描。',
  parameters: {
    type: 'object',
    properties: {
      url: { type: 'string', description: '要检查的 http/https 地址（只检查你有权限的站点）' },
    },
  },
  async run(args) {
    const url = String(args.url || '').trim();
    if (!/^https?:\/\//i.test(url)) return { ok: false, output: '只支持 http/https' };
    let res;
    try {
      res = await fetch(url, { redirect: 'manual', headers: { 'User-Agent': 'AI-Coder-Security-Audit/0.1' }, signal: AbortSignal.timeout(20000) });
    } catch (e) { return { ok: false, output: '请求失败：' + e.message }; }
    const h = res.headers;
    const chain = [];
    let cur = res;
    let loc = url;
    for (let i = 0; i < 5 && cur.status >= 300 && cur.status < 400; i++) {
      const next = cur.headers.get('location');
      if (!next) break;
      chain.push({ from: loc, status: cur.status, to: next });
      loc = new URL(next, loc).toString();
      try { cur = await fetch(loc, { redirect: 'manual', headers: { 'User-Agent': 'AI-Coder-Security-Audit/0.1' }, signal: AbortSignal.timeout(20000) }); } catch (e) { break; }
    }
    const finalUrl = loc;
    const hh = cur.headers;
    const checks = [];
    const add = (ok, name, detail, sev) => checks.push({ ok, name, detail, sev: ok ? 'ok' : (sev || 'medium') });
    add(/^https:/i.test(finalUrl), '最终使用 HTTPS', finalUrl, 'high');
    add(!!hh.get('strict-transport-security'), 'HSTS', hh.get('strict-transport-security') || '缺失：建议 max-age=31536000; includeSubDomains', 'high');
    add(!!hh.get('content-security-policy'), 'CSP', hh.get('content-security-policy') || '缺失：按页面实际需要收紧 script-src/object-src', 'high');
    add(!!hh.get('x-content-type-options'), 'X-Content-Type-Options', hh.get('x-content-type-options') || '缺失：建议 nosniff', 'medium');
    add(!!hh.get('x-frame-options') || /frame-ancestors/i.test(hh.get('content-security-policy') || ''), '防点击劫持', hh.get('x-frame-options') || 'CSP 未含 frame-ancestors', 'medium');
    add(!!hh.get('referrer-policy'), 'Referrer-Policy', hh.get('referrer-policy') || '缺失：建议 strict-origin-when-cross-origin', 'low');
    add(!hh.get('server'), '隐藏 Server 版本', hh.get('server') ? '暴露：' + hh.get('server') : '', 'low');
    add(!hh.get('x-powered-by'), '隐藏 X-Powered-By', hh.get('x-powered-by') ? '暴露：' + hh.get('x-powered-by') : '', 'low');
    const acao = hh.get('access-control-allow-origin');
    add(!(acao === '*'), 'CORS 来源', acao === '*' ? '允许任意来源，确认是否必要' : (acao || '未开放'), 'medium');

    let cookies = [];
    if (typeof hh.getSetCookie === 'function') cookies = hh.getSetCookie();
    else if (hh.get('set-cookie')) cookies = [hh.get('set-cookie')];
    for (const c of cookies.slice(0, 20)) {
      const first = c.split(';')[0].split('=')[0].trim();
      const low = c.toLowerCase();
      const missing = [];
      if (!/;\s*secure(?:;|$)/.test(low) && /^https:/i.test(finalUrl)) missing.push('Secure');
      if (!/;\s*httponly(?:;|$)/.test(low)) missing.push('HttpOnly');
      if (!/;\s*samesite=/i.test(low)) missing.push('SameSite');
      if (missing.length) checks.push({ ok: false, name: 'Cookie ' + first, detail: '缺少 ' + missing.join('/'), sev: 'medium' });
      else checks.push({ ok: true, name: 'Cookie ' + first, detail: 'Secure/HttpOnly/SameSite 已设置', sev: 'ok' });
    }

    const bad = checks.filter(x => !x.ok);
    const lines = ['检查 ' + url + ' → ' + finalUrl + '，HTTP ' + cur.status];
    if (chain.length) {
      lines.push('跳转链：');
      for (const c of chain) lines.push('  ' + c.status + ' ' + c.from + ' → ' + c.to);
    }
    lines.push('', '通过 ' + (checks.length - bad.length) + ' / ' + checks.length + ' 项：');
    for (const c of checks) lines.push('  [' + (c.ok ? 'ok' : c.sev) + '] ' + c.name + (c.detail ? '  ' + c.detail : ''));
    lines.push('', '这是被动配置检查，不包含漏洞利用或攻击；只检查你有权限的站点。');
    return { ok: true, output: lines.join('\n').slice(0, 16000) };
  },
};
