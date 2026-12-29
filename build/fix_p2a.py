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

s = load('Research.java')

# ---------- 21. 页面缓存文件名别用 hashCode（不同页会撞同一份缓存） ----------
s = rep(s,
'''    private static File cacheFile(String url) {
        File base = new File(App.dir(), "pagecache");
        if (!base.exists()) base.mkdirs();
        return new File(base, Integer.toHexString(normUrl(url).hashCode()) + ".txt");
    }''',
'''    private static File cacheFile(String url) {
        File base = new File(App.dir(), "pagecache");
        if (!base.exists()) base.mkdirs();
        // 用内容指纹（MD5 前 16 位）而不是 hashCode：hashCode 只有 32 位，
        // 缓存攒到几千页就会撞名，A 页的正文会被当成 B 页的内容塞进证据里。
        return new File(base, fingerprint(normUrl(url)) + ".txt");
    }

    /** 字符串的稳定指纹（两个 32 位哈希拼起来），用于文件名，不用来校验正文。 */
    private static String fingerprint(String s) {
        try {
            java.security.MessageDigest md = java.security.MessageDigest.getInstance("MD5");
            byte[] d = md.digest((s == null ? "" : s).getBytes("UTF-8"));
            StringBuilder sb = new StringBuilder();
            for (int i = 0; i < 8; i++) sb.append(String.format("%02x", d[i]));
            return sb.toString();
        } catch (Throwable t) {
            return Integer.toHexString((s == null ? "" : s).hashCode()) + "-"
                    + Integer.toHexString((s == null ? "" : s).length());
        }
    }''', 'cache-name')

# ---------- 22. 英文月份要词边界，别把普通单词里的 may/mar 当日期删 ----------
s = rep(s,
'''        String mon = "(?:jan(?:uary)?|feb(?:ruary)?|mar(?:ch)?|apr(?:il)?|may|jun(?:e)?|jul(?:y)?|"
                + "aug(?:ust)?|sep(?:tember)?|oct(?:ober)?|nov(?:ember)?|dec(?:ember)?)";''',
'''        // 必须带词边界：不带的话 "summary 3" 里的 mary、"primary 5" 这类都会被当成日期删掉。
        String mon = "\\\\b(?:jan(?:uary)?|feb(?:ruary)?|mar(?:ch)?|apr(?:il)?|may|jun(?:e)?|jul(?:y)?|"
                + "aug(?:ust)?|sep(?:tember)?|oct(?:ober)?|nov(?:ember)?|dec(?:ember)?)";''', 'mon-word')

# ---------- 23. 逐句核对不能把整池核对的结果盖掉 ----------
s = rep(s,
'''        if (badNum > 0) {
            lastBadNum = badNum;''',
'''        if (badNum > 0) {
            // 只能往上取大：整池核对可能已经查出 4 处，逐句核对只查出 2 处，
            // 以前这里直接赋值会把数字改小，上层据此判断「要不要重答」就会放过编造。
            lastBadNum = Math.max(lastBadNum, badNum);''', 'badnum-max')

save('Research.java', s)
print('done-part6')
