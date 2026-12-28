package com.codeagent.local;

import android.content.Context;

import java.io.File;
import java.io.FileInputStream;
import java.io.InputStream;
import java.security.MessageDigest;
import java.util.ArrayList;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;

/**
 * 模型包完整性：给每份权重记「文件级 SHA-256 + 清单」，加载前核对。
 *
 * <p>为什么要有它：以前判断「文件对不对」只看两件事——是不是 GGUF 魔数、体积够不够。
 * 这两条挡得住 HTML 错误页，挡不住「下到 99% 被截断但体积达标」「镜像站换了同名不同量化的文件」
 * 「USB 拷贝中途断掉又续上」这三类。它们的结果都一样：模型能过前面的检查，一加载就莫名其妙失败，
 * 或者更糟——加载成功但输出全乱。</p>
 *
 * <p>三条规矩：</p>
 * <ol>
 *   <li><b>登记用全量</b>：下载完、导入完立刻算一次 SHA-256，和体积、修改时间、来源一起写进清单。
 *       这道计算要读一遍文件，但只在拿到新文件时做一次。</li>
 *   <li><b>核对用便宜判据</b>：日常加载先比体积和修改时间，两者都没变就认为没动过——
 *       不然每加载一次 4G 文件都要多等十几秒。</li>
 *   <li><b>只有不一致才拒载</b>：体积或内容对上不，直接拒载并写清「清单里是多少、现在是多少」；
 *       清单里没有记录的文件（用户自己拷进来的）不拦，首次加载补算一次并登记，
 *       来源写「本机补算」，绝不假装它经过了官方校验。</li>
 * </ol>
 */
public final class ModelIntegrity {

    /** 校验记录（也供「加载诊断」之外单独翻）。 */
    public static final String LOG = "debug_integrity.txt";
    /** 清单文件：一行一份文件。 */
    private static final String STORE = "model_manifest.txt";

    public static final String OK = "校验通过";
    public static final String FIRST = "首次登记";
    public static final String CHANGED = "与清单不符";
    public static final String PART = "体积不对";
    public static final String ERROR = "校验出错";

    /** 算大文件校验时的进度回调，可为 null。 */
    public interface Progress {
        void onProgress(long done, long total);
    }

    /** 一次核对的结果。 */
    public static class Status {
        public String path = "";
        public String state = FIRST;
        public String expect = "";
        public String actual = "";
        public long expectBytes = 0;
        public long nowBytes = 0;
        public String source = "";
        public String note = "";

        /** 该不该拒绝加载：只有「改过/不完整」才拦，缺记录不拦。 */
        public boolean blocked() {
            return CHANGED.equals(state) || PART.equals(state) || ERROR.equals(state);
        }

        /**
         * 多行说明：给「加载被拦下」的提示和诊断日志用，把清单里记的和现在这份都摊开。
         * 只描述事实，不猜原因——原因交给加载诊断里的分类去说。
         */
        public String text() {
            StringBuilder b = new StringBuilder();
            b.append("模型完整性：").append(state);
            if (path != null && path.length() > 0) b.append("（").append(new File(path).getName()).append("）");
            if (nowBytes > 0) {
                b.append("\n现在这份 ").append(ModelIntegrity.mb(nowBytes));
                if (expectBytes > 0) b.append("，清单登记的是 ").append(ModelIntegrity.mb(expectBytes));
            }
            if (expect != null && expect.length() > 0) b.append("\n清单校验值 ").append(shortSha(expect));
            if (actual != null && actual.length() > 0) b.append("，实际算出来 ").append(shortSha(actual));
            if (source != null && source.length() > 0) b.append("\n登记来源 ").append(source);
            if (note != null && note.length() > 0) b.append("\n").append(note);
            return b.toString();
        }
    }

    private ModelIntegrity() {
    }

    // ---------------------------------------------------------------- 对外

    /** 算一份文件的 SHA-256（十六进制小写）。 */
    public static String sha256(File f, Progress cb) throws Exception {
        MessageDigest md = MessageDigest.getInstance("SHA-256");
        long total = f.length();
        InputStream in = new FileInputStream(f);
        try {
            byte[] buf = new byte[1 << 20];
            long done = 0;
            long nextTick = 0;
            int n;
            while ((n = in.read(buf)) > 0) {
                md.update(buf, 0, n);
                done += n;
                if (cb != null && done >= nextTick) {
                    cb.onProgress(done, total);
                    nextTick = done + (64L << 20);
                }
            }
            if (cb != null) cb.onProgress(total, total);
        } finally {
            try {
                in.close();
            } catch (Throwable ignored) {
            }
        }
        byte[] d = md.digest();
        StringBuilder sb = new StringBuilder(d.length * 2);
        for (byte b : d) {
            sb.append(Character.forDigit((b >> 4) & 0xF, 16));
            sb.append(Character.forDigit(b & 0xF, 16));
        }
        return sb.toString();
    }

    /** 日常核对：体积一样、修改时间没变就直接放行；变了才重算。 */
    public static Status check(File f) {
        Status s = new Status();
        if (f == null) {
            s.state = ERROR;
            s.note = "没有拿到文件路径";
            return s;
        }
        s.path = f.getAbsolutePath();
        s.nowBytes = f.isFile() ? f.length() : 0;
        Entry e = find(f);
        if (!f.isFile()) {
            s.state = ERROR;
            s.note = "文件不存在";
            return s;
        }
        if (e == null) {
            s.state = FIRST;
            s.note = "清单里没有这份文件的记录。首次加载时会补算一次并登记，之后每次加载都按它核对。";
            return s;
        }
        s.expect = e.sha;
        s.expectBytes = e.bytes;
        s.source = e.source;
        if (f.length() != e.bytes) {
            s.state = PART;
            // 两个数都要摆出来：只写 MB 时，差几十个字节会显示成一样的数，看着像没问题
            s.note = "清单记的是 " + exact(e.bytes) + "，现在这份是 " + exact(f.length())
                    + "。文件被换过、被截断，或者复制没完成。";
            return s;
        }
        if (f.lastModified() != e.mtime) {
            try {
                s.actual = sha256(f, null);
            } catch (Throwable t) {
                s.state = ERROR;
                s.note = "算校验值时读文件失败：" + t.getMessage();
                return s;
            }
            if (!s.actual.equalsIgnoreCase(e.sha)) {
                s.state = CHANGED;
                s.note = "体积一样，但内容变了（SHA-256 对不上）。";
                return s;
            }
            // 内容一致、只是被复制/恢复动过时间戳：更新清单里的时间，免得下次又白算一遍
            updateMtime(f, e);
            s.state = OK;
            s.note = "体积和修改时间动过，但内容与清单一致，已同步时间戳。";
            return s;
        }
        s.state = OK;
        s.note = "体积与修改时间都和清单一致，没动过。";
        return s;
    }

    /** 强制全量重算，用户主动点「重新校验」时用。 */
    public static Status verifyDeep(File f, Progress cb) {
        Status s = new Status();
        s.path = f == null ? "" : f.getAbsolutePath();
        if (f == null || !f.isFile()) {
            s.state = ERROR;
            s.note = "文件不存在";
            return s;
        }
        s.nowBytes = f.length();
        Entry e = find(f);
        if (e != null) {
            s.expect = e.sha;
            s.expectBytes = e.bytes;
            s.source = e.source;
        }
        try {
            s.actual = sha256(f, cb);
        } catch (Throwable t) {
            s.state = ERROR;
            s.note = "算校验值时出错：" + t.getMessage();
            return s;
        }
        if (e == null) {
            s.state = FIRST;
            s.note = "清单里没有记录，这次算出的值可以直接登记。";
            return s;
        }
        if (s.actual.equalsIgnoreCase(e.sha)) {
            s.state = OK;
            s.note = "全量重算与清单一致。";
        } else {
            s.state = CHANGED;
            s.note = "全量重算与清单不一致。";
        }
        return s;
    }

    /** 登记一份文件（下载/导入完成时，或首次加载用户自带文件时）。返回登记用的 SHA-256。 */
    public static String record(File f, String source, Progress cb) {
        if (f == null || !f.isFile()) return "";
        String sha;
        try {
            sha = sha256(f, cb);
        } catch (Throwable t) {
            App.append(LOG, "[登记失败] " + f.getName() + " " + t.getMessage());
            return "";
        }
        save(f, sha, source);
        App.append(LOG, "[登记] " + f.getName() + " · " + mb(f.length()) + " · SHA-256 "
                + shortSha(sha) + " · 来源 " + (source == null ? "未知" : source));
        return sha;
    }

    /** 给界面用的一行结论。 */
    public static String line(Status s) {
        if (s == null) return "未核对";
        String head = s.state;
        if (s.expect.length() > 0 && s.actual.length() > 0 && !s.expect.equalsIgnoreCase(s.actual)) {
            head += "（清单 " + shortSha(s.expect) + " / 实际 " + shortSha(s.actual) + "）";
        }
        return head + "：" + s.note;
    }

    /** 更短的一行：给设置页那种一行小字用，不带校验值。 */
    public static String shortLine(Status s) {
        if (s == null) return "未核对";
        String note = s.note == null ? "" : s.note;
        if (note.length() > 110) note = note.substring(0, 110) + "…";
        return s.state + (note.length() > 0 ? " · " + note : "");
    }

    public static String shortSha(String s) {
        if (s == null) return "";
        return s.length() <= 16 ? s : s.substring(0, 16);
    }

    // ---------------------------------------------------------------- 清单读写

    private static class Entry {
        String sha = "";
        long bytes = 0;
        long mtime = 0;
        String path = "";
        String source = "";
        long when = 0;
    }

    private static File store() {
        return new File(App.dir(), STORE);
    }

    private static Map<String, Entry> load() {
        Map<String, Entry> map = new LinkedHashMap<String, Entry>();
        File f = store();
        if (!f.isFile()) return map;
        try {
            String all = Util.readText(f);
            String[] lines = all.split("\n");
            for (String ln : lines) {
                if (ln == null || ln.trim().length() == 0) continue;
                String[] p = ln.split("\\|", -1);
                if (p.length < 6) continue;
                Entry e = new Entry();
                e.sha = p[0].trim();
                try {
                    e.bytes = Long.parseLong(p[1].trim());
                    e.mtime = Long.parseLong(p[2].trim());
                    e.when = Long.parseLong(p[5].trim());
                } catch (Throwable t) {
                    continue;
                }
                e.path = p[3];
                e.source = p[4];
                if (e.sha.length() == 64) map.put(key(e.path), e);
            }
        } catch (Throwable ignored) {
        }
        return map;
    }

    private static void saveAll(Map<String, Entry> map) {
        StringBuilder sb = new StringBuilder();
        for (Entry e : map.values()) {
            sb.append(e.sha).append('|').append(e.bytes).append('|').append(e.mtime).append('|')
                    .append(clean(e.path)).append('|').append(clean(e.source)).append('|')
                    .append(e.when).append('\n');
        }
        try {
            Util.writeText(store(), sb.toString());
        } catch (Throwable t) {
            App.append(LOG, "[清单写入失败] " + t.getMessage());
        }
    }

    /** 同一个文件可能被搬到别处：先按完整路径找，找不到再按文件名找（文件名撞了就别认）。 */
    private static Entry find(File f) {
        if (f == null) return null;
        Map<String, Entry> map = load();
        Entry e = map.get(key(f.getAbsolutePath()));
        if (e != null) return e;
        String name = f.getName();
        List<Entry> sameName = new ArrayList<Entry>();
        for (Entry x : map.values()) {
            String p = x.path;
            int i = p.lastIndexOf('/');
            String n = i >= 0 ? p.substring(i + 1) : p;
            if (n.equals(name)) sameName.add(x);
        }
        // 同名只有一条才认；同名的有多份说明是真撞名，宁可当「首次登记」也不乱套
        return sameName.size() == 1 ? sameName.get(0) : null;
    }

    private static void save(File f, String sha, String source) {
        Map<String, Entry> map = load();
        Entry e = new Entry();
        e.sha = sha;
        e.bytes = f.length();
        e.mtime = f.lastModified();
        e.path = f.getAbsolutePath();
        e.source = source == null ? "未知" : source;
        e.when = System.currentTimeMillis();
        map.put(key(e.path), e);
        saveAll(map);
    }

    private static void updateMtime(File f, Entry old) {
        Map<String, Entry> map = load();
        Entry e = map.get(key(old.path));
        if (e == null) return;
        e.mtime = f.lastModified();
        e.bytes = f.length();
        e.path = f.getAbsolutePath();
        map.remove(key(old.path));
        map.put(key(e.path), e);
        saveAll(map);
    }

    private static String key(String path) {
        return path == null ? "" : path.trim();
    }

    private static String clean(String s) {
        return s == null ? "" : s.replace('|', ' ').replace('\n', ' ');
    }

    private static String mb(long bytes) {
        return String.format(java.util.Locale.US, "%.0f MB", bytes / 1024.0 / 1024.0);
    }

    /** 带精确字节数的说法：差几个字节时 MB 会显示成同一个数，看不出问题。 */
    private static String exact(long bytes) {
        return bytes + " 字节（" + mb(bytes) + "）";
    }
}
