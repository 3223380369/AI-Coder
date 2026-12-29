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

# ---------- 31. Prefs 布尔读取要容错，别让一个旧键打挂整页 ----------
s = load('Prefs.java')
s = rep(s,
'''    public boolean b(String k, boolean def) {
        return sp.getBoolean(k, def);
    }''',
'''    public boolean b(String k, boolean def) {
        try {
            return sp.getBoolean(k, def);
        } catch (Throwable t) {
            // 同一个键在历史版本里可能存过别的类型（早期有把开关存成字符串的写法），
            // 直接 getBoolean 会抛 ClassCastException，把一个旧键变成整页设置打不开。
            try {
                Object o = sp.getAll().get(k);
                if (o instanceof String) return Boolean.parseBoolean(String.valueOf(o));
                if (o instanceof Number) return ((Number) o).intValue() != 0;
            } catch (Throwable ignored) {
            }
            return def;
        }
    }''', 'prefs-b')
save('Prefs.java', s)

# ---------- 32. 文本消毒只摘掉注入词本身，别把整段正文削掉 ----------
s = load('TextKit.java')
s = rep(s,
'''        for (String k : inj) {
            int i = t.indexOf(k);
            while (i >= 0) {
                int end = Math.min(t.length(), i + k.length() + 60);
                t = t.substring(0, i) + "…" + t.substring(end);
                i = t.indexOf(k, i + 1);
            }
        }''',
'''        for (String k : inj) {
            int i = t.indexOf(k);
            while (i >= 0) {
                // 只把注入词本身换成省略号，后面的正文一个字都不动。
                // 以前连同后面 60 个字一起删，讲提示词注入的技术文档会被削成碎片，
                // 明明是一手好材料，进证据包却看不懂了。
                t = t.substring(0, i) + "…" + t.substring(i + k.length());
                i = t.indexOf(k, i + 1);
            }
        }''', 'textkit-sanitize')
s = rep(s,
'''            String key = (e.url == null ? "" : e.url) + "#" + Integer.toHexString(t.hashCode())
                    + "#" + t.length();''',
'''            // 键里带上正文前 64 字：只靠 hashCode 的话，两段不同的正文撞了哈希会被当成重复删掉。
            String key = (e.url == null ? "" : e.url) + "#" + Integer.toHexString(t.hashCode())
                    + "#" + t.length() + "#" + (t.length() > 64 ? t.substring(0, 64) : t);''', 'textkit-dedupe')
save('TextKit.java', s)

# ---------- 33. 账本文件名别串味 ----------
s = load('Ledger.java')
s = rep(s,
'''    private static File fileFor(String question) {
        File d = dir();
        String key = Integer.toHexString(question.hashCode()) + "-"
                + Integer.toHexString(question.length());
        return new File(d, key + ".json");
    }''',
'''    private static File fileFor(String question) {
        File d = dir();
        // 以前只用 hashCode + 长度：两个不同问题撞了哈希就会共用同一份账本，
        // A 问题「搜过什么」会挡住 B 问题的第一次检索。这里换成问题的稳定指纹。
        return new File(d, fingerprint(question) + ".json");
    }

    /** 问题的稳定指纹（MD5 前 8 字节），只用来命名文件。 */
    private static String fingerprint(String q) {
        String s = q == null ? "" : q.trim();
        try {
            java.security.MessageDigest md = java.security.MessageDigest.getInstance("MD5");
            byte[] d = md.digest(s.getBytes("UTF-8"));
            StringBuilder sb = new StringBuilder();
            for (int i = 0; i < 8; i++) sb.append(String.format("%02x", d[i]));
            return sb.toString();
        } catch (Throwable t) {
            return Integer.toHexString(s.hashCode()) + "-" + s.length();
        }
    }''', 'ledger-name')
save('Ledger.java', s)

# ---------- 34. 底座下载：包已下完时别再发 Range 拿到 0 字节 ----------
s = load('BaseRoot.java')
s = rep(s,
'''            int code = conn.getResponseCode();
            long total;
            boolean append;
            if (code == 206) {
                String cr = conn.getHeaderField("Content-Range");
                total = parseTotal(cr, have);
                append = true;
            } else if (code == 200) {''',
'''            int code = conn.getResponseCode();
            long total;
            boolean append;
            if (code == 206) {
                String cr = conn.getHeaderField("Content-Range");
                total = parseTotal(cr, have);
                // 服务器说「从 have 开始没内容了」：说明本地这份已经下全，只是还没解压。
                // 以前这种情况会拿到 0 字节然后判「下载不完整」，怎么点都装不上。
                if (total > 0 && have >= total) {
                    if (p != null) p.on("压缩包已完整（" + (have / 1048576) + " MB），直接解压", have, have);
                    return;
                }
                append = true;
            } else if (code == 200) {''', 'baseroot-resume')
save('BaseRoot.java', s)
print('done-part9')
