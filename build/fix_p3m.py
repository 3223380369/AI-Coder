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

s = load('Agent.java')

# ---------- 51. 裸年份不再当「必须联网」信号 ----------
s = rep(s,
'''                "latest", "release note", "changelog", "today", "price", "weather", "news",
                "2025", "2026", "2027"};''',
'''                "latest", "release note", "changelog", "today", "price", "weather", "news",
                // 只认带「年」的写法：光秃秃一个 2025 会大量出现在文件名、版本号、代码里，
                // 拿它当联网信号，等于把正常任务随手改道去搜网页。
                "2025年", "2026年", "2027年", "2025 年", "2026 年", "2027 年"};''', 'needsfacts-year')

# ---------- 52. 深读提示按真实页数说话 ----------
s = rep(s,
'''            if (deep.length() > 0) {
                if (l != null) l.onNote("📄 已读取 " + (deep.indexOf("【正文摘录") >= 0 ? "命中页正文" : "页面"));
            }''',
'''            if (deep.length() > 0) {
                // 以前这里判断「正文里有没有标记」，标记是自己拼进去的，等于恒为真。
                // 直接报真实读到的页数。
                if (l != null) l.onNote("📄 已读取 " + pages + " 个命中页正文");
            }''', 'deep-note')

# ---------- 53. 不认识的命令不许落进写文件分支 ----------
s = rep(s,
'''        } else {
            String name = Util.safeName(c.arg);
            if (!prefs.allowWrite()) {''',
'''        } else if ("WRITE".equals(c.name)) {
            String name = Util.safeName(c.arg);
            if (!prefs.allowWrite()) {''', 'write-explicit')

s = rep(s,
'''                    result = ok ? "[工具结果 · WRITE " + name + "]\\n已保存成功，共 "
                            + code.length() + " 字符。" : "[工具结果 · WRITE]\\n写入失败";
                }
            }
        }
        setStatus("思考中…");''',
'''                    result = ok ? "[工具结果 · WRITE " + name + "]\\n已保存成功，共 "
                            + code.length() + " 字符。" : "[工具结果 · WRITE]\\n写入失败";
                }
            }
        } else {
            // 以前这里是「其余全部按写文件处理」：模型拼错一个命令名，就会拿回答里的代码块
            // 去覆盖同名文件。现在不认识的命令一律不动盘，只回报不认识。
            result = "[工具结果 · " + c.name + "]\\n（不认识这个指令，已跳过，没有动任何文件）";
            if (l != null) l.onNote("⚠ 未知指令：" + c.name);
        }
        setStatus("思考中…");''', 'unknown-cmd')
save('Agent.java', s)
print('done-part15')
