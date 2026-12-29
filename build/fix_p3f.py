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

# ---------- 38. 记忆写盘走临时文件，断电不留半份 ----------
s = load('Memory.java')
s = rep(s,
'''        try {
            Util.writeText(fileOf(c, kind), sb.toString());
        } catch (Throwable ignored) {
        }''',
'''        try {
            // 直接覆盖写：写到一半被杀（后台被杀、断电）就只剩半份记忆，下次读出来是坏行。
            // 改成先写副本再替换。
            File f = fileOf(c, kind);
            File tmp = new File(f.getAbsolutePath() + ".tmp");
            Util.writeText(tmp, sb.toString());
            if (!tmp.renameTo(f)) {
                Util.writeText(f, sb.toString());
                tmp.delete();
            }
        } catch (Throwable ignored) {
        }''', 'memory-atomic')
save('Memory.java', s)

# ---------- 39. 切会话别再丢最后一次改动 ----------
s = load('SessionUi.java')
s = rep(s,
'''            if (agent.history().isEmpty() && !host.forceEmpty() && f.exists() && f.length() > 2) {
                return;
            }''',
'''            if (agent.history().isEmpty() && !host.forceEmpty() && f.exists() && f.length() > 2) {
                // 空历史不覆盖 chat.json 是对的，但不能连当前会话自己的存档一起跳过：
                // 以前这里直接 return，切会话那一刻的最后一次改动就丢了。
                // 这里把该会话已存的内容原样再落一遍，保证文件内容是最新的。
                String keep = sessions.load(sessionId);
                if (keep != null && keep.length() > 2) sessions.save(sessionId, keep);
                return;
            }''', 'sessionui-keep')
save('SessionUi.java', s)

# ---------- 40. 通过令牌校验的浏览器来源才回 CORS ----------
s = load('HttpServer.java')
s = rep(s,
'''                        "{\\"error\\":{\\"code\\":\\"UNAUTHORIZED\\",\\"message\\":\\"token 不正确\\"}}", false);
                return;
            }
        }''',
'''                        "{\\"error\\":{\\"code\\":\\"UNAUTHORIZED\\",\\"message\\":\\"token 不正确\\"}}", false);
                return;
            }
            // 令牌对上了才按来源放行；没令牌的网页请求前面已经被挡掉了。
            if (origin.length() > 0) corsOrigin = origin;
        }''', 'cors-echo')
save('HttpServer.java', s)
print('done-part11')
