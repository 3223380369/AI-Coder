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

# ---------- 17. 全双工底噪：真有人声时一点都不跟 ----------
s = load('Duplex.java')
s = rep(s,
'''                if (rms < floor) {
                    floor = floor * 0.85f + rms * 0.15f;
                } else {
                    // 底噪只在「安静」时往上跟：否则朗读的余音会把底噪顶起来，人声就判不出来了
                    floor = floor * 0.995f + rms * 0.005f;
                }''',
'''                if (rms < floor) {
                    // 环境变安静了：快速跟下来，门槛跟着降，小声说话也能被听见
                    floor = floor * 0.85f + rms * 0.15f;
                } else if (rms < floor * 1.8f) {
                    // 比底噪略高：环境噪声的自然波动，慢慢跟上去，
                    // 否则环境变吵之后门槛太低会一直误触发
                    floor = floor * 0.995f + rms * 0.005f;
                }
                // 明显高于底噪（真有人说话、或是朗读的余音）：一点都不跟。
                // 以前这里是无条件慢跟随，朗读持续几十秒就会把底噪慢慢顶到人声电平，
                // 于是「一开口就停下朗读」再也判不出来。''', 'duplex-floor')
save('Duplex.java', s)

# ---------- 18. 附件：MIME 认不出别当文本读，旧图别顺手删掉已挂的视频音频 ----------
s = load('MainActivity.java')
s = rep(s,
'''        final String mime;
        String m = "";
        try {
            m = String.valueOf(getContentResolver().getType(uri));
        } catch (Throwable ignored) {
        }
        mime = m;
        final String name = fileNameOf(uri);''',
'''        final String name = fileNameOf(uri);
        final String mime;
        String m = "";
        try {
            m = getContentResolver().getType(uri);
        } catch (Throwable ignored) {
        }
        if (m == null || m.length() == 0 || "null".equals(m)) {
            // 有些来源（第三方文件管理器、聊天软件导出的文件）根本不报类型，
            // 以前 String.valueOf(null) 得到字符串 "null"，图片就掉进文本分支被当 UTF-8 读成乱码。
            m = guessMime(name);
        }
        mime = m;''', 'attach-mime')
s = rep(s,
'''                        // 清掉上一张，避免缓存越攒越大
                        File[] old = dir.listFiles();
                        if (old != null) for (File o : old) o.delete();''',
'''                        // 只清上一张图，别把已经挂上的视频/音频一起删了
                        // （以前是清空整个 attach 目录，先挂视频再选图，视频就没了）
                        File[] old = dir.listFiles();
                        if (old != null) {
                            for (File o : old) {
                                String on = o.getName().toLowerCase(java.util.Locale.US);
                                if (on.startsWith("img") && (on.endsWith(".jpg") || on.endsWith(".jpeg")
                                        || on.endsWith(".png") || on.endsWith(".webp") || on.endsWith(".gif"))) {
                                    o.delete();
                                }
                            }
                        }''', 'attach-clear')
s = rep(s,
'''                    } else {
                        InputStream in = getContentResolver().openInputStream(uri);
                        java.io.ByteArrayOutputStream bo = new java.io.ByteArrayOutputStream();''',
'''                    } else if (mime.startsWith("text/") || mime.contains("json")
                            || mime.contains("xml") || mime.contains("javascript")) {
                        InputStream in = getContentResolver().openInputStream(uri);
                        java.io.ByteArrayOutputStream bo = new java.io.ByteArrayOutputStream();''', 'attach-textbranch')
s = rep(s,
'''                        if (text.trim().length() == 0) err = "这个文件读不出文本";
                    }''',
'''                        if (text.trim().length() == 0) err = "这个文件读不出文本";
                    } else {
                        // 类型认不出的二进制文件：明确拒绝，不要当文本硬读成乱码
                        err = "认不出这个文件的类型（" + mime + "），没法当文本或图片处理";
                    }''', 'attach-binreject')
# 新增 guessMime
s = rep(s,
'''    private String fileNameOf(Uri uri) {''',
'''    /** 按扩展名猜类型：对方不给 MIME 时的兜底，认不出返回二进制。 */
    private static String guessMime(String name) {
        String n = name == null ? "" : name.toLowerCase(java.util.Locale.US);
        if (n.endsWith(".jpg") || n.endsWith(".jpeg")) return "image/jpeg";
        if (n.endsWith(".png")) return "image/png";
        if (n.endsWith(".webp")) return "image/webp";
        if (n.endsWith(".gif")) return "image/gif";
        if (n.endsWith(".mp4")) return "video/mp4";
        if (n.endsWith(".webm")) return "video/webm";
        if (n.endsWith(".mkv")) return "video/x-matroska";
        if (n.endsWith(".3gp")) return "video/3gpp";
        if (n.endsWith(".wav")) return "audio/wav";
        if (n.endsWith(".mp3")) return "audio/mpeg";
        if (n.endsWith(".m4a")) return "audio/mp4";
        if (n.endsWith(".ogg") || n.endsWith(".opus")) return "audio/ogg";
        if (n.endsWith(".flac")) return "audio/flac";
        if (n.endsWith(".aac")) return "audio/aac";
        if (n.endsWith(".amr")) return "audio/amr";
        String[] texts = {".txt", ".md", ".json", ".csv", ".java", ".py", ".js", ".ts", ".xml",
                ".html", ".htm", ".css", ".yaml", ".yml", ".log", ".kt", ".c", ".h", ".cpp", ".sh",
                ".ini", ".conf", ".sql", ".gradle", ".properties"};
        for (String t : texts) if (n.endsWith(t)) return "text/plain";
        return "application/octet-stream";
    }

    private String fileNameOf(Uri uri) {''', 'attach-guessmime')
save('MainActivity.java', s)

print('done-part4')
