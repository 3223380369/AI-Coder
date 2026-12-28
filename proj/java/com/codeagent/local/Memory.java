package com.codeagent.local;

import android.content.Context;

import java.io.File;
import java.util.ArrayList;
import java.util.Collections;
import java.util.Comparator;
import java.util.List;

/**
 * 三层记忆。三层各有各的生命周期，混在一起会越用越慢、越用越乱：
 *
 * <ul>
 *   <li>知识库（KnowledgeBase）：用户自己的文档切段 + 向量，长期不动，靠索引文件管。</li>
 *   <li>长期记忆（这里）：用户说过的偏好、常用事实、结论。有容量上限，满了先淘汰最久没用、权重最低的。</li>
 *   <li>短期草稿（这里）：最近几轮问过什么、答过什么。按天数自动过期，不占长期名额。</li>
 * </ul>
 *
 * <p>检索同样是「关键词 + 向量」两路：型号、版本号、错误码这类词，纯向量搜不出来。
 * 存盘用纯文本（制表符分隔），坏了能直接用文件管理器打开看，不需要专门的数据库。
 */
public final class Memory {

    public static final String LONG_FILE = "mem_long.txt";
    public static final String SHORT_FILE = "mem_short.txt";

    /** 存进去 KIND_LONG = 长期，KIND_SHORT = 短期。 */
    public static final int KIND_LONG = 1;
    public static final int KIND_SHORT = 2;

    public static class Item {
        public String text;
        public long ts;
        public double weight;
        public int kind;
        public double score;
    }

    private Memory() {
    }

    private static File dir(Context c) {
        if (c != null) return c.getFilesDir();
        return App.dir();
    }

    private static File fileOf(Context c, int kind) {
        return new File(dir(c), kind == KIND_LONG ? LONG_FILE : SHORT_FILE);
    }

    // ------------------------------------------------------------------ 写

    /** 记一条长期记忆（用户明确说「记住」、或系统判断这是稳定偏好时用）。 */
    public static void remember(Context c, String text) {
        add(c, text, KIND_LONG, 1.0);
    }

    /** 记一条短期草稿（每轮对话自动记，几天后自动过期）。 */
    public static void scratch(Context c, String text) {
        add(c, text, KIND_SHORT, 0.5);
    }

    /**
     * 写记忆必须串行：每轮答完都会自动记一笔（后台线程），工具链里也可能同时记，
     * 两个线程各自「读-改-写」同一份文件时后写的会把先写的整段盖掉，用户会觉得"刚说的它怎么又忘了"。
     */
    private static synchronized void add(Context c, String text, int kind, double weight) {
        String t = clean(text);
        if (t.length() < 4) return;
        List<Item> list = read(c, kind);
        // 同一条重复说就不重复存：命中已有条目时把权重和时间往前推
        for (Item it : list) {
            if (it.text.equals(t)) {
                it.ts = System.currentTimeMillis();
                it.weight = Math.min(3.0, it.weight + 0.3);
                write(c, kind, list);
                return;
            }
        }
        Item it = new Item();
        it.text = t;
        it.ts = System.currentTimeMillis();
        it.weight = weight;
        it.kind = kind;
        list.add(it);
        trim(list, kind == KIND_LONG ? longCap(c) : shortCap(c));
        write(c, kind, list);
    }

    private static String clean(String s) {
        if (s == null) return "";
        String t = s.replace("\r", " ").replace("\n", " ").replace("\t", " ");
        t = t.replaceAll("\\s+", " ").trim();
        if (t.length() > 600) t = t.substring(0, 600) + "…";
        return t;
    }

    /** 超上限就淘汰：权重低的先走，同权重按时间老的先走。 */
    private static void trim(List<Item> list, int cap) {
        if (cap <= 0 || list.size() <= cap) return;
        Collections.sort(list, new Comparator<Item>() {
            public int compare(Item a, Item b) {
                if (a.weight != b.weight) return a.weight < b.weight ? -1 : 1;
                return a.ts < b.ts ? -1 : (a.ts > b.ts ? 1 : 0);
            }
        });
        while (list.size() > cap) list.remove(0);
    }

    private static int longCap(Context c) {
        int v = c == null ? 300 : new Prefs(c).i("mem_long_cap", 300);
        return v <= 0 ? 0 : v;
    }

    private static int shortCap(Context c) {
        int v = c == null ? 120 : new Prefs(c).i("mem_short_cap", 120);
        return v <= 0 ? 0 : v;
    }

    private static int shortDays(Context c) {
        int v = c == null ? 3 : new Prefs(c).i("mem_short_days", 3);
        return v < 0 ? 0 : v;
    }

    // ------------------------------------------------------------------ 读

    private static synchronized List<Item> read(Context c, int kind) {
        List<Item> out = new ArrayList<Item>();
        File f = fileOf(c, kind);
        if (!f.exists()) return out;
        String all;
        try {
            all = Util.readText(f);
        } catch (Throwable t) {
            return out;
        }
        long cutoff = 0;
        if (kind == KIND_SHORT) {
            int days = shortDays(c);
            if (days > 0) cutoff = System.currentTimeMillis() - days * 86400000L;
        }
        for (String ln : all.split("\n")) {
            if (ln.trim().length() == 0) continue;
            String[] p = ln.split("\t", 4);
            if (p.length < 4) continue;
            try {
                Item it = new Item();
                it.ts = Long.parseLong(p[0]);
                it.weight = Double.parseDouble(p[1]);
                it.kind = Integer.parseInt(p[2]);
                it.text = p[3];
                if (cutoff > 0 && it.ts < cutoff) continue;
                out.add(it);
            } catch (Throwable ignored) {
            }
        }
        return out;
    }

    private static synchronized void write(Context c, int kind, List<Item> list) {
        StringBuilder sb = new StringBuilder();
        for (Item it : list) {
            sb.append(it.ts).append('\t').append(it.weight).append('\t').append(it.kind)
                    .append('\t').append(it.text).append('\n');
        }
        try {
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
        }
    }

    // ------------------------------------------------------------------ 检索

    /**
     * 检索记忆：关键词初筛（最多 60 条）→ 有向量模型时再算余弦 → 0.55 关键词 + 0.45 向量。
     * 不设「命中不了就返回空」的硬门槛：记忆本来就少，宁可多带回几条让模型自己判断。
     */
    public static List<Item> recall(Context c, String query, int k) {
        List<Item> pool = new ArrayList<Item>();
        pool.addAll(read(c, KIND_LONG));
        pool.addAll(read(c, KIND_SHORT));
        if (pool.isEmpty() || query == null || query.trim().length() == 0) return new ArrayList<Item>();
        List<String> terms = TextKit.terms(query);
        List<Item> cand = new ArrayList<Item>();
        for (Item it : pool) {
            double kw = terms.isEmpty() ? 0 : TextKit.score(it.text, terms, query);
            it.score = kw;
            if (kw > 0) cand.add(it);
        }
        // 关键词全不中时，长期记忆里权重最高的几条仍然值得带上（用户偏好类往往是这个话题的前提）
        if (cand.isEmpty()) {
            List<Item> longs = new ArrayList<Item>();
            for (Item it : pool) {
                if (it.kind == KIND_LONG) longs.add(it);
            }
            // 注释一直写的是“权重最高的几条”，但以前是把全部长期记忆塞进候选再按关键词分排，
            // 分数全为 0 时顺序就是文件顺序，高权重的偏好可能被后面的截断挤掉。
            Collections.sort(longs, new Comparator<Item>() {
                public int compare(Item a, Item b) {
                    if (a.weight != b.weight) return a.weight > b.weight ? -1 : 1;
                    if (a.ts != b.ts) return a.ts > b.ts ? -1 : 1;
                    return 0;
                }
            });
            cand.addAll(longs);
        }
        Collections.sort(cand, new Comparator<Item>() {
            public int compare(Item a, Item b) {
                return b.score < a.score ? -1 : (b.score > a.score ? 1 : 0);
            }
        });
        // 候选要算向量，向量是真跑推理：一次算太多，每轮对话都会被拖慢。
        // 按「要带几条」反推候选量，够挑就行，不做全量语义比对。
        int candCap = k <= 0 ? 24 : Math.max(16, Math.min(48, k * 6));
        if (cand.size() > candCap) cand = new ArrayList<Item>(cand.subList(0, candCap));
        float[] qv = Embed.ready() ? Embed.vec(query) : null;
        for (Item it : cand) {
            double kw = it.score <= 0 ? 0 : 1.0 - Math.exp(-it.score / 6.0);
            if (qv != null) {
                float[] v = Embed.vec(it.text);
                double cos = (v == null) ? 0 : Embed.cos(qv, v);
                it.score = 0.55 * kw + 0.45 * Math.max(0, cos);
            } else {
                it.score = kw;
            }
            // 长期记忆略微优先：偏好类的信息比「刚问过什么」更值得反复带上
            if (it.kind == KIND_LONG) it.score += 0.05;
        }
        Collections.sort(cand, new Comparator<Item>() {
            public int compare(Item a, Item b) {
                return b.score < a.score ? -1 : (b.score > a.score ? 1 : 0);
            }
        });
        if (k > 0 && cand.size() > k) return new ArrayList<Item>(cand.subList(0, k));
        return cand;
    }

    /** 拼成给模型看的材料块，编号用 [M1]，和知识库 [K1]、联网 [1] 区分开。 */
    public static String block(List<Item> hits) {
        if (hits == null || hits.isEmpty()) return "";
        StringBuilder sb = new StringBuilder("【关于这位用户的记忆 · 不是联网结果，也不是他的文档】\n");
        int i = 1;
        for (Item it : hits) {
            sb.append("[M").append(i++).append("] ")
                    .append(it.kind == KIND_LONG ? "长期" : "最近")
                    .append(" · ").append(it.text).append("\n");
        }
        sb.append("用法：这些是用户自己说过的事，可以直接拿来当背景；"
                + "和当前问题无关就忽略，不要硬扯到回答里，也不要编造没记过的内容。");
        return sb.toString();
    }

    // ------------------------------------------------------------------ 每轮自动记

    /**
     * 每轮答完自动记一笔：先记短期；如果用户这句话像是在交代长期偏好（"以后都…""记住…""我叫…"），
     * 同时升成长期。只记问句和答案开头，不整段存，避免把整篇长回答灌进记忆。
     */
    public static void rememberTurn(Context c, String question, String answer) {
        if (c == null) return;
        Prefs p = new Prefs(c);
        if (!p.b(Prefs.K_MEM_ON, true)) return;
        String q = clean(question);
        String a = clean(answer);
        if (q.length() == 0) return;
        if (q.length() > 200) q = q.substring(0, 200) + "…";
        if (a.length() > 240) a = a.substring(0, 240) + "…";
        // 必须标明哪句是用户说的、哪句是模型当时的回答：
        // 以前混成一条「问：…答：…」，召回时会把模型自己的话当成「用户说过的事」。
        scratch(c, "用户说：" + q + "　｜当时模型答：" + a);
        if (looksStable(q)) remember(c, "用户说：" + q);
    }

    /** 判断这句话是不是在交代「长期有效」的事。宁可少记，不要乱记。 */
    static boolean looksStable(String q) {
        String[] keys = {"记住", "以后都", "以后就", "每次都", "一直用", "我的名字", "我叫", "我是做",
                "我习惯", "别忘", "不要再", "以后不要", "默认用", "统一用", "我偏好", "我喜欢"};
        for (String k : keys) if (q.contains(k)) return true;
        return false;
    }

    // ------------------------------------------------------------------ 状态

    public static int count(Context c, int kind) {
        return read(c, kind).size();
    }

    public static String summary(Context c) {
        int l = count(c, KIND_LONG);
        int s = count(c, KIND_SHORT);
        int days = shortDays(c);
        return "长期记忆 " + l + " 条（上限 " + (longCap(c) == 0 ? "不限" : String.valueOf(longCap(c))) + "）"
                + " · 短期草稿 " + s + " 条（" + (days <= 0 ? "不过期" : days + " 天过期") + "）";
    }

    public static void clear(Context c, int kind) {
        try {
            Util.writeText(fileOf(c, kind), "");
        } catch (Throwable ignored) {
        }
    }
}
