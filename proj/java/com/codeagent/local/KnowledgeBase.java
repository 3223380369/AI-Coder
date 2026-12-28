package com.codeagent.local;

import android.content.Context;

import java.io.DataInputStream;
import java.io.DataOutputStream;
import java.io.File;
import java.io.FileInputStream;
import java.io.FileOutputStream;
import java.util.ArrayList;
import java.util.Collections;
import java.util.Comparator;
import java.util.List;

/**
 * 本地知识库（RAG）：把工作区与 docs 目录里的文本切成段、用 bge 向量模型算向量、
 * 存成一个紧凑的二进制索引；提问时按余弦相似度取最相关的几段当参考材料。
 *
 * <p>参考公开项目（PocketOrca）的做法：应用自带一个小向量模型、索引落在本地、
 * 检索结果进上下文而不进训练。这里同样不依赖任何在线服务，索引文件是 kb.bin。
 * 没有向量模型时直接报「索引不可用」，不做假检索。
 */
public final class KnowledgeBase {

    public static final String FILE_NAME = "kb.bin";

    public static class Chunk {
        public String src;
        public String text;
        public float[] v;
        public double score;
        public int id;
    }

    public static class Result {
        public boolean ok;
        public String msg;
        public int chunks;
        public int files;
    }

    private static List<Chunk> mem;
    private static long memStamp = -1;

    private KnowledgeBase() {
    }

    private static File file(Context c) {
        return new File(c.getFilesDir(), FILE_NAME);
    }

    private static File metaFile(Context c) {
        return new File(c.getFilesDir(), "kb_meta.txt");
    }

    /** 索引统计：段数 / 文件数 / 维度 / 时间，全从磁盘读，用来在设置页显示真实状态。 */
    public static String summary(Context c) {
        File m = metaFile(c);
        if (!m.exists()) return "还没有索引（把文档放进工作区或 files/docs，然后点「重建索引」）";
        String s = Util.readText(m);
        return s.trim().length() == 0 ? "索引为空" : s.trim();
    }

    public static int count(Context c) {
        List<Chunk> list = load(c);
        return list == null ? 0 : list.size();
    }

    /** 建索引进行中的计数：重建可能跑几十秒，切后台时要挂前台服务免得被系统回收。 */
    private static final java.util.concurrent.atomic.AtomicInteger BUILDING =
            new java.util.concurrent.atomic.AtomicInteger();

    /** 是否正在重建索引。 */
    public static boolean building() {
        return BUILDING.get() > 0;
    }

    /** 建索引：workspace + files/docs 下所有文本文件。向量模型不可用就直接失败并说明原因。 */
    public static Result build(Context c, Progress p) {
        BUILDING.incrementAndGet();
        try {
            return buildInner(c, p);
        } finally {
            BUILDING.decrementAndGet();
        }
    }

    private static Result buildInner(Context c, Progress p) {
        Result r = new Result();
        if (!Embed.ready()) {
            r.ok = false;
            r.msg = "向量模型不可用：" + Embed.status();
            return r;
        }
        Tuning tn = new Tuning(c);
        int chunk = tn.kbChunk();
        int overlap = tn.kbOverlap();
        long maxFile = tn.kbMaxFile();
        List<File> files = new ArrayList<File>();
        collect(new File(c.getFilesDir(), "workspace"), files, 0, maxFile);
        collect(new File(c.getFilesDir(), "docs"), files, 0, maxFile);
        if (files.isEmpty()) {
            r.ok = false;
            r.msg = "没找到可索引的文本：把 .md/.txt/.py/.java 等文件放进工作区，或点「导入文档」";
            return r;
        }
        // 增量：先按旧索引的「文件→段」和「路径→mtime」把没改过的文件整段复用。
        // 但复用有个前提：盘上那些向量必须是「同一个模型、同一个维度」算出来的。
        // 用户换了向量模型（或换了维度）还拿旧向量来复用，余弦相似度就是两套不同空间的数，
        // 检索出来的段落看着像随机挑的。签名不一致就整份当没有，全量重算。
        String sig = Embed.signature();
        String oldSig = readSignature(c);
        boolean sameModel = oldSig.length() > 0 && oldSig.equals(sig);
        if (!sameModel && oldSig.length() > 0) {
            App.append("debug_pipeline.txt", "[知识库] 向量模型变了（" + oldSig + " → " + sig + "），旧索引不复用");
        }
        java.util.Map<String, Long> oldStamp = sameModel ? readStamps(c) : new java.util.HashMap<String, Long>();
        java.util.Map<String, List<Chunk>> bySrc = new java.util.HashMap<String, List<Chunk>>();
        List<Chunk> previous = sameModel ? load(c) : null;
        if (previous != null) {
            for (Chunk ch : previous) {
                List<Chunk> l = bySrc.get(ch.src);
                if (l == null) {
                    l = new ArrayList<Chunk>();
                    bySrc.put(ch.src, l);
                }
                l.add(ch);
            }
        }
        java.util.Map<String, Long> newStamp = new java.util.HashMap<String, Long>();
        List<Chunk> out = new ArrayList<Chunk>();
        int segs = 0;
        int reused = 0;
        for (File f : files) {
            String rel = relName(c, f);
            Long old = oldStamp.get(f.getAbsolutePath());
            // 认文件必须用相对路径：工作区和文档目录里很可能各有一个 README.md，
            // 只按文件名认，重建索引时会把 A 的段落当成 B 的复用，检索出来的内容是错的。
            List<Chunk> keep = bySrc.get(rel);
            if (old != null && old == f.lastModified() && keep != null && !keep.isEmpty()) {
                out.addAll(keep);
                segs += keep.size();
                reused++;
                newStamp.put(f.getAbsolutePath(), f.lastModified());
                if (p != null) p.onStep(f.getName() + "（复用）", out.size(), segs);
                continue;
            }
            String text = safeRead(f);
            if (text == null || text.trim().length() < 20) continue;
            List<String> parts = split(text, chunk, overlap);
            if (parts.isEmpty()) continue;
            segs += parts.size();
            for (String part : parts) {
                float[] v = Embed.vec(part);
                if (v == null) continue;
                Chunk ch = new Chunk();
                ch.src = rel;
                ch.text = part;
                ch.v = v;
                out.add(ch);
            }
            newStamp.put(f.getAbsolutePath(), f.lastModified());
            if (p != null) p.onStep(f.getName(), out.size(), segs);
        }
        if (out.isEmpty()) {
            r.ok = false;
            r.msg = "切出 " + segs + " 段，但一段向量都没算出来（向量模型异常：" + Embed.status() + "）";
            return r;
        }
        // 编号固定下来，方便回答里引用 [K3] 这种
        for (int i = 0; i < out.size(); i++) out.get(i).id = i + 1;
        boolean saved = save(c, out);
        if (!saved) {
            // 写盘失败就别再写「这些文件已索引」的戳：写了的话下次重建会以为它们没变、
            // 直接复用内存里那批段落，而盘上其实没有索引，重启后知识库永远是空的。
            r.ok = false;
            r.chunks = out.size();
            r.files = files.size();
            r.msg = "索引算完了但写盘失败（" + out.size() + " 段 / " + files.size() + " 个文件）："
                    + "请检查存储空间后重试；本次结果只在当前会话有效";
            App.dump("debug_pipeline.txt", "[知识库] " + r.msg);
            return r;
        }
        saveStamps(c, newStamp);
        writeSignature(c, sig);
        synchronized (KnowledgeBase.class) {
            mem = out;
            memStamp = file(c).lastModified();
        }
        r.ok = true;
        r.chunks = out.size();
        r.files = files.size();
        r.msg = "索引完成：" + out.size() + " 段 / " + files.size() + " 个文件 / " + Embed.dim() + " 维"
                + "（分块 " + chunk + " · 重叠 " + overlap + " · 复用未改文件 " + reused + "）";
        Util.writeText(metaFile(c), r.msg + "\n向量模型 " + sig + "\n时间 " + new java.util.Date()
                + "\n目录：工作区 + files/docs");
        App.dump("debug_pipeline.txt", "[知识库] " + r.msg);
        return r;
    }

    /** 索引是用哪个向量模型算的（文件名|维度），存在 kb_sig.txt。 */
    private static String readSignature(Context c) {
        try {
            File f = new File(c.getFilesDir(), "kb_sig.txt");
            if (!f.exists()) return "";
            return Util.readText(f).trim();
        } catch (Throwable t) {
            return "";
        }
    }

    private static void writeSignature(Context c, String sig) {
        try {
            Util.writeText(new File(c.getFilesDir(), "kb_sig.txt"), sig == null ? "" : sig);
        } catch (Throwable ignored) {
        }
    }

    private static java.util.Map<String, Long> readStamps(Context c) {
        java.util.Map<String, Long> m = new java.util.HashMap<String, Long>();
        File f = new File(c.getFilesDir(), "kb_files.txt");
        if (!f.exists()) return m;
        for (String ln : Util.readText(f).split("\n")) {
            String[] p = ln.split("\t");
            if (p.length < 2) continue;
            try {
                m.put(p[0], Long.parseLong(p[1]));
            } catch (Throwable ignored) {
            }
        }
        return m;
    }

    private static void saveStamps(Context c, java.util.Map<String, Long> m) {
        StringBuilder sb = new StringBuilder();
        for (java.util.Map.Entry<String, Long> e : m.entrySet()) {
            sb.append(e.getKey()).append('\t').append(e.getValue()).append('\n');
        }
        try {
            Util.writeText(new File(c.getFilesDir(), "kb_files.txt"), sb.toString());
        } catch (Throwable ignored) {
        }
    }

    public interface Progress {
        void onStep(String name, int chunks, int segs);
    }

    private static String safeRead(File f) {
        try {
            return Util.readText(f);
        } catch (Throwable t) {
            return null;
        }
    }

    /**
     * 文件在应用私有目录里的相对路径：索引里用它当来源标识，
     * 这样工作区和文档目录里的同名文件不会互相冒充。
     */
    private static String relName(Context c, File f) {
        try {
            String base = c.getFilesDir().getCanonicalPath();
            String p = f.getCanonicalPath();
            if (p.startsWith(base)) {
                String r = p.substring(base.length());
                while (r.startsWith("/") || r.startsWith("\\")) r = r.substring(1);
                if (r.length() > 0) return r;
            }
        } catch (Throwable ignored) {
        }
        return f.getName();
    }

    private static void collect(File dir, List<File> out, int depth, long maxFile) {
        // 以前写死 3 层：文档夹在 docs/2026/项目/某类/ 下面就永远进不了知识库，而且界面上不说。
        // 现在层数跟着设置走（默认 8），要更深就在设置里调。
        int maxDepth = 8;
        try {
            android.content.Context c = App.ctx();
            if (c != null) {
                int d = new Prefs(c).i("kb_depth", 0);
                if (d > 0) maxDepth = d;
            }
        } catch (Throwable ignored) {
        }
        if (dir == null || !dir.exists() || depth > maxDepth) return;
        File[] fs = dir.listFiles();
        if (fs == null) return;
        for (File f : fs) {
            String nm = f.getName();
            if (f.isDirectory()) {
                if (nm.equals(".git") || nm.equals("node_modules") || nm.equals(".trash")
                        || nm.equals("pagecache")) continue;
                collect(f, out, depth + 1, maxFile);
                continue;
            }
            if (f.length() == 0 || f.length() > maxFile) continue;
            if (textual(f.getName())) out.add(f);
        }
    }

    private static boolean textual(String name) {
        String n = name.toLowerCase(java.util.Locale.US);
        String[] ok = {".md", ".txt", ".py", ".java", ".kt", ".js", ".ts", ".json", ".xml",
                ".c", ".h", ".cpp", ".hpp", ".html", ".css", ".csv", ".log", ".sh", ".yml", ".yaml", ".toml"};
        for (String s : ok) if (n.endsWith(s)) return true;
        return false;
    }

    /** 按段落切块：优先在换行处断开，块间留 overlap 字重叠，避免一句话被切成两半。 */
    static List<String> split(String text, int chunk, int overlap) {
        List<String> out = new ArrayList<String>();
        String t = text.replace("\r", "");
        int i = 0;
        while (i < t.length()) {
            int end = Math.min(t.length(), i + chunk);
            if (end < t.length()) {
                int nl = t.lastIndexOf('\n', end);
                if (nl > i + chunk / 2) end = nl;
            }
            String seg = t.substring(i, end).trim();
            if (seg.length() >= 20) out.add(seg);
            if (end >= t.length()) break;
            i = Math.max(i + 1, end - overlap);
        }
        return out;
    }

    /**
     * 索引落盘走「先写临时文件再改名」：直接覆盖的话，写到一半被杀进程（手机很常见）
     * 会留下半截文件，下次读出来全是坏数据，用户会觉得"我的文档全没了"。
     */
    private static boolean save(Context c, List<Chunk> list) {
        File dst = file(c);
        File tmp = new File(dst.getPath() + ".tmp");
        DataOutputStream o = null;
        try {
            o = new DataOutputStream(new FileOutputStream(tmp));
            o.writeUTF("KB1");
            o.writeInt(Embed.dim());
            o.writeInt(list.size());
            for (Chunk ch : list) {
                o.writeUTF(ch.src == null ? "" : ch.src);
                o.writeUTF(ch.text);
                o.writeInt(ch.v.length);
                for (float x : ch.v) o.writeFloat(x);
            }
            o.flush();
            o.close();
            o = null;
            if (tmp.renameTo(dst)) return true;
            // rename 会失败（目标被占用、跨挂载点）。原来这里直接返回失败，注释里写的
            // 「退回到直接覆盖」根本没实现，用户只会看到「索引算完了但写盘失败」。
            if (dst.exists() && dst.delete() && tmp.renameTo(dst)) return true;
            try {
                java.io.FileInputStream in = new java.io.FileInputStream(tmp);
                try {
                    java.io.FileOutputStream outF = new java.io.FileOutputStream(dst, false);
                    try {
                        byte[] bb = new byte[8192];
                        int nn;
                        while ((nn = in.read(bb)) > 0) outF.write(bb, 0, nn);
                        outF.flush();
                    } finally {
                        outF.close();
                    }
                } finally {
                    in.close();
                }
                tmp.delete();
                return true;
            } catch (Throwable t) {
                return false;
            }
        } catch (Throwable t) {
            return false;
        } finally {
            try {
                if (o != null) o.close();
            } catch (Throwable ignored) {
            }
            if (tmp.exists() && !tmp.equals(dst)) {
                // rename 成功时临时文件已经不在了；还留着说明这次没存进去，清掉，
                // 别让 .tmp 在私有目录里越积越多，也别让下次误读到半截索引。
                try {
                    tmp.delete();
                } catch (Throwable ignored) {
                }
            }
        }
    }

    private static List<Chunk> load(Context c) {
        File f = file(c);
        if (!f.exists()) return null;
        synchronized (KnowledgeBase.class) {
            if (mem != null && memStamp == f.lastModified()) return mem;
        }
        DataInputStream in = null;
        try {
            in = new DataInputStream(new FileInputStream(f));
            String magic = in.readUTF();
            if (!"KB1".equals(magic)) return null;
            int dim = in.readInt();
            int n = in.readInt();
            List<Chunk> list = new ArrayList<Chunk>(n);
            for (int i = 0; i < n; i++) {
                Chunk ch = new Chunk();
                ch.src = in.readUTF();
                ch.text = in.readUTF();
                int d = in.readInt();
                if (d != dim || d <= 0) return null;
                ch.v = new float[d];
                for (int k = 0; k < d; k++) ch.v[k] = in.readFloat();
                ch.id = i + 1;
                list.add(ch);
            }
            synchronized (KnowledgeBase.class) {
                mem = list;
                memStamp = f.lastModified();
            }
            return list;
        } catch (Throwable t) {
            return null;
        } finally {
            try {
                if (in != null) in.close();
            } catch (Throwable ignored) {
            }
        }
    }

    /**
     * 检索：三路合并排序 —— 向量相似度 + 关键词命中 + 同文件相邻段加成。
     *
     * <p>只用向量会漏东西：型号、版本号、错误码这类「查得到就是查得到、查不到就是查不到」的词，
     * 在向量空间里彼此贴得很近，靠余弦分不出来。所以这里把关键词命中单独算一路，
     * 按 0.7 向量 + 0.3 关键词 合成总分；向量模型不可用时退化成纯关键词，也不再直接返回空。
     *
     * <p>同一文件里已经有一段高分时，它前后相邻的段通常是在讲同一件事，给一点加成。
     * 同一文件最多取 2 段；k 传 0 或负数表示不设上限。
     */
    public static List<Chunk> search(Context c, String query, int k, double minScore) {
        if (query == null || query.trim().length() == 0) return new ArrayList<Chunk>();
        List<Chunk> all = load(c);
        if (all == null || all.isEmpty()) return new ArrayList<Chunk>();
        float[] qv = Embed.vec(query);
        List<String> terms = TextKit.terms(query);
        boolean hasVec = qv != null;
        List<Chunk> hits = new ArrayList<Chunk>();
        for (Chunk ch : all) {
            double vec = (hasVec && ch.v != null) ? Embed.cos(qv, ch.v) : 0.0;
            double kwRaw = terms.isEmpty() ? 0.0 : TextKit.score(ch.text, terms, query);
            // 关键词原始分没有上界，压到 0–1：命中越多、越集中，越接近 1
            double kw = kwRaw <= 0 ? 0.0 : 1.0 - Math.exp(-kwRaw / 6.0);
            double s = hasVec ? (0.70 * vec + 0.30 * kw) : (0.85 * kw);
            // 强关键词命中（型号、错误码、版本号整串出现）直接放行，不受综合门槛卡住
            boolean strong = kwRaw >= 6.0;
            if (s >= minScore || strong) {
                // 用浅拷贝，避免把分数写回共享缓存
                Chunk cp = new Chunk();
                cp.src = ch.src;
                cp.text = ch.text;
                cp.v = ch.v;
                cp.id = ch.id;
                cp.score = strong ? Math.max(s, minScore) : s;
                hits.add(cp);
            }
        }
        // 同文件相邻段加成：先按分排序，再给「邻居已入选」的段加一点，最后重排
        Collections.sort(hits, new Comparator<Chunk>() {
            public int compare(Chunk a, Chunk b) {
                return b.score < a.score ? -1 : (b.score > a.score ? 1 : 0);
            }
        });
        int top = Math.min(hits.size(), Math.max(8, k > 0 ? k * 2 : 8));
        java.util.Map<String, java.util.List<Integer>> picked = new java.util.HashMap<String, java.util.List<Integer>>();
        for (int i = 0; i < top; i++) {
            Chunk ch = hits.get(i);
            java.util.List<Integer> ids = picked.get(ch.src);
            if (ids == null) {
                ids = new ArrayList<Integer>();
                picked.put(ch.src, ids);
            }
            ids.add(ch.id);
        }
        for (Chunk ch : hits) {
            java.util.List<Integer> ids = picked.get(ch.src);
            if (ids == null) continue;
            for (Integer id : ids) {
                if (id != null && Math.abs(id.intValue() - ch.id) == 1) {
                    ch.score += 0.04;
                    break;
                }
            }
        }
        Collections.sort(hits, new Comparator<Chunk>() {
            public int compare(Chunk a, Chunk b) {
                return b.score < a.score ? -1 : (b.score > a.score ? 1 : 0);
            }
        });
        List<Chunk> out = new ArrayList<Chunk>();
        java.util.Map<String, Integer> per = new java.util.HashMap<String, Integer>();
        for (Chunk h : hits) {
            Integer n = per.get(h.src);
            int cnt = n == null ? 0 : n.intValue();
            if (cnt >= 2) continue;
            per.put(h.src, cnt + 1);
            out.add(h);
            if (k > 0 && out.size() >= k) break;
        }
        return out;
    }

    /** 拼成给模型看的材料块：编号用 [K1]，和联网证据的 [1] 区分开，避免编号混用。 */
    public static String block(List<Chunk> hits) {
        StringBuilder sb = new StringBuilder("【本地知识库 · 来自你自己的文档，不是联网结果】\n");
        for (Chunk ch : hits) {
            sb.append("[K").append(ch.id).append("] 《").append(ch.src).append("》")
                    .append(" 相关度 ").append(String.format(java.util.Locale.US, "%.2f", ch.score))
                    .append("\n").append(ch.text.trim()).append("\n\n");
        }
        sb.append("要求：用到上面内容时在句末写真实编号，例如 [K1]；不要照抄引用占位符；"
                + "材料没写到的不要补；这些是用户自己的文档，与联网材料编号互不通用。");
        return sb.toString();
    }
}
