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

# ---------- 61. 清理页的存储统计：日志不再按名单点，目录遍历防绕圈 ----------
s = load('SettingsCleanPage.java')
s = rep(s,
'''        long models = dirSize(new File(ctx.getFilesDir(), "models"));
        long ws = dirSize(new File(ctx.getFilesDir(), "workspace"));
        long logs = 0;
        String[] names = {"debug_pipeline.txt", "debug_search.txt", "debug_evidence.txt",
                "debug_audio.txt", "debug_video.txt", "debug_http.txt", "debug_backup.txt",
                "debug_kb.txt", "debug_dedup.txt", "debug_ledger.txt", "debug_guard.txt",
                "debug_selfcheck.txt", "boot.txt", "crash.txt", "netdiag.txt"};
        for (String s : names) {
            File f = new File(ctx.getFilesDir(), s);
            if (f.exists()) logs += f.length();
        }''',
'''        long models = dirSize(new File(ctx.getFilesDir(), "models"), 0);
        long ws = dirSize(new File(ctx.getFilesDir(), "workspace"), 0);
        long logs = 0;
        // 不再写死一份日志名单：files 目录下所有 .txt 都算日志。
        // 以前只数那十几个，后来新增的日志文件悄悄占着空间，清理页却看不见。
        File[] tf = ctx.getFilesDir().listFiles();
        if (tf != null) {
            for (File f : tf) {
                if (f.isFile() && f.getName().toLowerCase(java.util.Locale.US).endsWith(".txt")) {
                    logs += f.length();
                }
            }
        }''', 'clean-logs')

s = rep(s,
'''    static long dirSize(File d) {
        if (d == null || !d.exists()) return 0;
        File[] fs = d.listFiles();
        if (fs == null) return 0;
        long n = 0;
        for (File f : fs) n += f.isDirectory() ? dirSize(f) : f.length();
        return n;
    }''',
'''    static long dirSize(File d) {
        return dirSize(d, 0);
    }

    static long dirSize(File d, int depth) {
        if (d == null || !d.exists()) return 0;
        // 层级过深或目录里存在指向上级的链接时，递归会绕着圈跑不完。
        if (depth > 12) return 0;
        File[] fs = d.listFiles();
        if (fs == null) return 0;
        long n = 0;
        for (File f : fs) n += f.isDirectory() ? dirSize(f, depth + 1) : f.length();
        return n;
    }''', 'clean-dirsize')
save('SettingsCleanPage.java', s)

# ---------- 62. 底座目录体积：符号链接成环时不许无限扫 ----------
s = load('BaseRoot.java')
s = rep(s,
'''        java.util.ArrayDeque<File> q = new java.util.ArrayDeque<File>();
        for (File f : fs) q.add(f);
        while (!q.isEmpty()) {
            File f = q.poll();
            if (f.isDirectory()) {
                File[] kids = f.listFiles();
                if (kids != null) for (File k : kids) q.add(k);
            } else {
                sum += f.length();
            }
        }''',
'''        java.util.ArrayDeque<File> q = new java.util.ArrayDeque<File>();
        java.util.HashSet<String> seen = new java.util.HashSet<String>();
        for (File f : fs) q.add(f);
        // 底座里全是 proot 的软链接，有链接指回上层目录时这种遍历会永远跑不完。
        // 用真实路径去重，再兜一个总数上限，遇到异常目录也能收手。
        int guard = 0;
        while (!q.isEmpty()) {
            if (++guard > 200000) break;
            File f = q.poll();
            if (f.isDirectory()) {
                try {
                    if (!seen.add(f.getCanonicalPath())) continue;
                } catch (Throwable t) {
                    continue;
                }
                File[] kids = f.listFiles();
                if (kids != null) for (File k : kids) q.add(k);
            } else {
                sum += f.length();
            }
        }''', 'baseroot-dirmb')
save('BaseRoot.java', s)
print('done-part19')
