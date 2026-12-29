# -*- coding: utf-8 -*-
import io, sys, os
BASE = r'D:\codeagent\proj\java\com\codeagent\local'
p = os.path.join(BASE, 'HttpServer.java')
with io.open(p, 'r', encoding='utf-8') as f:
    s = f.read()

block = '''        // 浏览器发起的请求一定带 Origin 或 Sec-Fetch-Site。本机接口默认不带令牌，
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
'''
if s.count(block) != 1:
    print('FAIL block count=%d' % s.count(block)); sys.exit(1)
s = s.replace(block, '')

anchor = '''        String need = apiToken();
'''
if s.count(anchor) != 1:
    print('FAIL anchor count=%d' % s.count(anchor)); sys.exit(1)
s = s.replace(anchor, anchor + block)

with io.open(p, 'w', encoding='utf-8', newline='') as f:
    f.write(s)
print('OK moved')
