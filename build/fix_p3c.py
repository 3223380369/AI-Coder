# -*- coding: utf-8 -*-
import io, sys, os
BASE = r'D:\codeagent\proj\java\com\codeagent\local'
def load(n):
    with io.open(os.path.join(BASE, n), 'r', encoding='utf-8') as f:
        return f.read()
def save(n, s):
    with io.open(os.path.join(BASE, n), 'w', encoding='utf-8', newline='') as f:
        f.write(s)
def rep(s, old, new, tag):
    c = s.count(old)
    if c != 1:
        print('FAIL[%s] count=%d' % (tag, c)); sys.exit(1)
    print('OK  [%s]' % tag)
    return s.replace(old, new)

s = load('HttpServer.java')

# ---------- 35. 收 Origin / Sec-Fetch-Site / chunked ----------
s = rep(s,
'''            } else if (low.startsWith("authorization:")) {
                auth = line.substring(14).trim();
            }
        }''',
'''            } else if (low.startsWith("authorization:")) {
                auth = line.substring(14).trim();
            } else if (low.startsWith("origin:")) {
                origin = line.substring(7).trim();
            } else if (low.startsWith("sec-fetch-site:")) {
                fetchSite = line.substring(15).trim();
            } else if (low.startsWith("transfer-encoding:") && low.indexOf("chunked") >= 0) {
                chunked = true;
            }
        }''', 'header-collect')

# 变量声明：跟着现有的 auth/len 走
s = rep(s,
'''        // token 鉴权：设置了 token 后，/api 与 /v1 都必须带 Authorization 或 ?token=
        String need = apiToken();''',
'''        // 浏览器发起的请求一定带 Origin 或 Sec-Fetch-Site。本机接口默认不带令牌，
        // 只要放开就等于「随便打开一个网页就能驱动本机模型、读写工作区」，必须挡住。
        if (origin.length() > 0 || "cross-site".equalsIgnoreCase(fetchSite)) {
            if (need.length() == 0) {
                reply(out, 403, "Forbidden", "application/json",
                        "{\\"error\\":{\\"code\\":\\"CROSS_SITE_BLOCKED\\","
                                + "\\"message\\":\\"浏览器跨站请求被拒绝。请先在设置→本地接口填一个令牌，"
                                + "并在请求头带上 Authorization: Bearer 令牌。\\"}}", true);
                return;
            }
        }
        if (chunked && len <= 0) {
            // 分块传输的请求体这条服务没有实现，以前会当成空 body 处理，
            // 客户端只看到「模型没输出」，根本不知道是格式问题。
            reply(out, 411, "Length Required", "application/json",
                    "{\\"error\\":{\\"code\\":\\"CHUNKED_UNSUPPORTED\\","
                            + "\\"message\\":\\"请用 Content-Length 提交请求体，暂不支持分块传输\\"}}", true);
            return;
        }
        // token 鉴权：设置了 token 后，/api 与 /v1 都必须带 Authorization 或 ?token=
        String need = apiToken();''', 'cross-site-guard')

# token 从 query 取时要解码（%2B 之类不解码永远对不上）
s = rep(s,
'''                for (String kv : query.split("&")) {
                    if (kv.startsWith("token=")) got = kv.substring(6);
                }''',
'''                for (String kv : query.split("&")) {
                    if (kv.startsWith("token=")) {
                        String raw = kv.substring(6);
                        try {
                            got = java.net.URLDecoder.decode(raw, "UTF-8");
                        } catch (Throwable t) {
                            got = raw;
                        }
                    }
                }''', 'token-decode')

# ---------- 36. messages 拼接：system 不该再当用户话注一遍 ----------
s = rep(s,
'''    private static String messagesText(String body) {
        StringBuilder sb = new StringBuilder();
        int at = 0;
        while (true) {
            int i = body.indexOf("\\"content\\"", at);
            if (i < 0) break;
            int q1 = body.indexOf('"', i + 9);
            if (q1 < 0) break;
            int q2 = findStringEnd(body, q1 + 1);
            if (q2 < 0) break;
            String val = unescape(body.substring(q1 + 1, q2));
            if (val.trim().length() > 0) {
                if (sb.length() > 0) sb.append("\\n");
                sb.append(val);
            }
            at = q2 + 1;
        }
        return sb.toString();
    }''',
'''    private static String messagesText(String body) {
        StringBuilder sb = new StringBuilder();
        int at = 0;
        while (true) {
            // 先认 role 再取它后面紧跟的那条 content：以前是无脑把所有 content 全拼进去，
            // 系统提示会被当成「用户说的话」再注一遍（顶层还有 system 时就是两遍），
            // 模型于是把规则当请求，回答容易跑偏。
            int ri = body.indexOf("\\"role\\"", at);
            if (ri < 0) break;
            int rq1 = body.indexOf('"', ri + 6);
            if (rq1 < 0) break;
            int rq2 = body.indexOf('"', rq1 + 1);
            if (rq2 < 0) break;
            String role = body.substring(rq1 + 1, rq2).trim().toLowerCase(Locale.US);
            int i = body.indexOf("\\"content\\"", rq2);
            if (i < 0) break;
            int q1 = body.indexOf('"', i + 9);
            if (q1 < 0) break;
            int q2 = findStringEnd(body, q1 + 1);
            if (q2 < 0) break;
            String val = unescape(body.substring(q1 + 1, q2));
            if (!"system".equals(role) && val.trim().length() > 0) {
                if (sb.length() > 0) sb.append("\\n");
                sb.append(val);
            }
            at = q2 + 1;
        }
        return sb.toString();
    }''', 'messages-text')

# ---------- 37. CORS 不再无条件放 * ----------
s = rep(s,
'''        h.append("Access-Control-Allow-Origin: *\\r\\n");
        h.append("Access-Control-Allow-Headers: *\\r\\n");''',
'''        // 不再无条件回 Access-Control-Allow-Origin: *：
        // 那等于告诉浏览器「任何站点都能读这个接口的返回」。只在请求确实带了 Origin
        // 且已经通过令牌校验时按来源放行，普通客户端（不经过浏览器）本来就不看这个头。
        if (corsOrigin.length() > 0) {
            h.append("Access-Control-Allow-Origin: ").append(corsOrigin).append("\\r\\n");
            h.append("Access-Control-Allow-Headers: Authorization, Content-Type\\r\\n");
            h.append("Vary: Origin\\r\\n");
        }''', 'cors')

s = rep(s,
'''    private void reply(OutputStream out, int code, String reason, String type, String body, boolean stream)''',
'''    /** 本次请求允许回显的来源；空表示不回 CORS 头。 */
    private String corsOrigin = "";

    private void reply(OutputStream out, int code, String reason, String type, String body, boolean stream)''', 'cors-field')

save('HttpServer.java', s)
print('done-part10')
