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

    /** 建索引：workspace + files/docs 下所有文本文件。向量模型不可用就直接失败并说明原因。 */
    public static Result build(Context c, Progress p) {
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
        // 增量：先按旧索引的「文件→段」和「路径→mtime」把没改过的文件整段复用
        java.util.Map<String, Long> oldStamp = readStamps(c);
        java.util.Map<String, List<Chunk>> bySrc = new java.util.HashMap<String, List<Chunk>>();
        List<Chunk> previous = load(c);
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
            Long old = oldStamp.get(f.getAbsolutePath());
            List<Chunk> keep = bySrc.get(f.getName());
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
                ch.src = f.getName();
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
        saveStamps(c, newStamp);
        synchronized (KnowledgeBase.class) {
            mem = out;
            memStamp = file(c).lastModified();
        }
        r.ok = saved;
        r.chunks = out.size();
        r.files = files.size();
        r.msg = (saved ? "索引完成：" : "索引算完了但写盘失败：")
                + out.size() + " 段 / " + files.size() + " 个文件 / " + Embed.dim() + " 维"
                + "（分块 " + chunk + " · 重叠 " + overlap + " · 复用未改文件 " + reused + "）";
        if (saved) {
            Util.writeText(metaFile(c), r.msg + "\n时间 " + new java.util.Date() + "\n目录：工作区 + files/docs");
            App.dump("debug_pipeline.txt", "[知识库] " + r.msg);
        }
        return r;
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

    private static void collect(File dir, List<File> out, int depth, long maxFile) {
        if (dir == null || !dir.exists() || depth > 3) return;
        File[] fs = dir.listFiles();
        if (fs == null) return;
        for (File f : fs) {
            if (f.isDirectory()) {
                collect(f, out, depth + 1, maxFile);
                continue;
            }
            if (f.length() == 0 || f.length() > maxFile) continue;
            if (textual(f.getName())) out.add(f);
        }
    }

    private static boolean textual(String name) {
        String n = name.toLowerCase();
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

    private static boolean save(Context c, List<Chunk> list) {
        DataOutputStream o = null;
        try {
            o = new DataOutputStream(new FileOutputStream(file(c)));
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
            return true;
        } catch (Throwable t) {
            return false;
        } finally {
            try {
                if (o != null) o.close();
            } catch (Throwable ignored) {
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

    /** 检索：余弦相似度排序，同一文件最多取 2 段（免得一份文档把名额吃光）。 */
    public static List<Chunk> search(Context c, String query, int k, double minScore) {
        if (query == null || query.trim().length() == 0) return new ArrayList<Chunk>();
        List<Chunk> all = load(c);
        if (all == null || all.isEmpty()) return new ArrayList<Chunk>();
        float[] qv = Embed.vec(query);
        if (qv == null) return new ArrayList<Chunk>();
        List<Chunk> hits = new ArrayList<Chunk>();
        for (Chunk ch : all) {
            double s = Embed.cos(qv, ch.v);
            if (s >= minScore) {
                // 用浅拷贝，避免把分数写回共享缓存
                Chunk cp = new Chunk();
                cp.src = ch.src;
                cp.text = ch.text;
                cp.v = ch.v;
                cp.id = ch.id;
                cp.score = s;
                hits.add(cp);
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
            if (out.size() >= k) break;
        }
        return out;
    }

    /** 拼成给模型看的材料块：编号用 [K1]，和联网证据的 [1] 区分开，避免编号混用。 */
    public static String block(List<Chunk> hits) {
        StringBuilder sb = new StringBuilder("【本地知识库 · 来自你自己的文档，不是联网结果】\n");
        for (Chunk ch : hits) {
            sb.append("[K").append(ch.id).append("] 《").append(ch.src).append("》")
                    .append(" 相似度 ").append(String.format(java.util.Locale.US, "%.2f", ch.score))
                    .append("\n").append(ch.text.trim()).append("\n\n");
        }
        sb.append("要求：用到上面内容时在句末写真实编号，例如 [K1]；不要照抄引用占位符；"
                + "材料没写到的不要补；这些是用户自己的文档，与联网材料编号互不通用。");
        return sb.toString();
    }
}
