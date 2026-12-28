package com.codeagent.local;

import org.json.JSONArray;
import org.json.JSONObject;

import java.io.File;
import java.text.SimpleDateFormat;
import java.util.ArrayList;
import java.util.Date;
import java.util.HashSet;
import java.util.LinkedHashMap;
import java.util.LinkedHashSet;
import java.util.List;
import java.util.Locale;
import java.util.Set;

/**
 * 研究账本（harness 侧状态），每个问题一份。
 *
 * 小模型（3B/4B）最大的毛病是「忘了自己搜过什么」，于是同一方向反复搜、抓到的东西反复丢、
 * 答案每轮漂移。光靠系统提示词里写「不要重复搜索」没用，因为它看不见状态。
 * 这里把状态外置成一段文本，每轮作为工具结果的一部分注入，模型每次都能看到：
 *   搜过哪些 query / 打开过哪些 URL 及结论 / 已覆盖哪些方向 / 还缺什么 / 预算还剩多少。
 *
 * 两条边界（v120 补）：
 *  1) 落盘恢复：进程被杀后同一问题续问，账本能恢复「搜过/开过」的记录，日志页可查；
 *     但**预算计数不落盘**——否则累计到上限就永久锁死，换问题也没救。
 *  2) 本轮/历史分开：重复拦截只看「本轮」的 query 与 URL；上一轮（或上个进程）的记录只用于
 *     展示和提醒，不会把新一轮的第一次检索误判成重复。
 *
 * 预算不写死：由 Tuning 按设备档位与上下文推导，换 32G 机器自动放大。
 */
public final class Ledger {

    public final String question;
    private final int searchCap;
    private final int fetchCap;
    private final int hostFloor;
    private final long ttlMs;
    private final File file;

    /** 落盘的历史（跨轮/跨进程可恢复），只用于展示。 */
    private final List<String> searches = new ArrayList<String>();
    private final LinkedHashMap<String, String> opened = new LinkedHashMap<String, String>();
    private final List<String> covered = new ArrayList<String>();
    private final List<String> missing = new ArrayList<String>();

    /** 只属于本轮的记录：重复拦截看这一组。 */
    private final Set<String> turnSearches = new HashSet<String>();
    private final Set<String> turnOpened = new HashSet<String>();

    private int searchCalls = 0;
    private int fetchCalls = 0;
    private int hosts = 0;
    /** 这次是接着上次的账本（跨轮或跨进程），提示里要说明“历史仅供参考”。 */
    private boolean restoredHistory = false;

    public Ledger(String question, Tuning tuning) {
        this.question = question == null ? "" : question.trim();
        this.searchCap = tuning.researchCap();
        this.fetchCap = Math.max(3, searchCap * 3);
        this.hostFloor = tuning.minHosts();
        this.ttlMs = Math.max(5, tuning.dedupMin()) * 60L * 1000L;
        this.file = fileFor(this.question);
        restore();
    }

    // ---------------------------------------------------------------- 重复判定（只看本轮）

    public synchronized boolean seenQuery(String q) {
        if (q == null) return false;
        return turnSearches.contains(q.trim().toLowerCase(Locale.ROOT));
    }

    public synchronized boolean seenUrl(String url) {
        return url != null && turnOpened.contains(normalize(url).toLowerCase(Locale.ROOT));
    }

    // ---------------------------------------------------------------- 记账

    public synchronized void search(String q) {
        String s = q == null ? "" : q.trim();
        searches.add(s);
        turnSearches.add(s.toLowerCase(Locale.ROOT));
        searchCalls++;
        App.append("debug_ledger.txt", ts() + " 搜索(" + searchCalls + "/" + searchCap + ") "
                + oneLine(s, 60));
        save();
    }

    public synchronized void fetch(String url, String verdict) {
        String n = normalize(url);
        opened.put(n, verdict == null ? "已打开" : verdict);
        turnOpened.add(n.toLowerCase(Locale.ROOT));
        fetchCalls++;
        App.append("debug_ledger.txt", ts() + " 打开(" + fetchCalls + "/" + fetchCap + ") "
                + oneLine(n, 70) + " → " + oneLine(verdict, 30));
        save();
    }

    public synchronized void missing(String direction) {
        if (direction == null || direction.trim().length() == 0) return;
        if (!missing.contains(direction)) {
            missing.add(direction.trim());
            save();
        }
    }

    public synchronized void covered(String direction) {
        if (direction == null || direction.trim().length() == 0) return;
        covered.add(direction.trim());
        save();
    }

    /** 收完一轮证据后统计来源独立域名，低于下限就记一条“待补搜”。 */
    public synchronized void observeEvidences(List<Research.Ev> evs) {
        LinkedHashSet<String> hs = new LinkedHashSet<String>();
        if (evs != null) {
            for (Research.Ev e : evs) {
                String h = Research.hostOf(e.url);
                if (h != null && h.length() > 0) hs.add(h);
            }
        }
        hosts = hs.size();
        if (evs != null && !evs.isEmpty() && hosts < hostFloor) {
            missing("来源只有 " + hosts + " 个独立站点（下限 " + hostFloor + "），需要换来源补搜");
        }
        save();
    }

    public synchronized boolean exhausted() {
        return searchCalls >= searchCap || fetchCalls >= fetchCap;
    }

    // ---------------------------------------------------------------- 注入给模型

    public synchronized String block() {
        StringBuilder sb = new StringBuilder("[搜索状态账本]\n");
        if (restoredHistory) {
            sb.append("说明：下面带「上次运行」的记录只作参考；如果本轮对话里没有对应编号材料，"
                    + "可以重新检索同样的 query（不要因为账本里有就直接放弃取证）。\n");
        }
        sb.append("问题：").append(oneLine(question, 80)).append('\n');
        sb.append("已搜 query：").append(searches.isEmpty() ? "（无）"
                : tail(searches, 6)).append('\n');
        if (opened.isEmpty()) {
            sb.append("已打开 URL：（无）\n");
        } else {
            sb.append("已打开 URL：\n");
            int n = 0;
            for (java.util.Map.Entry<String, String> e : opened.entrySet()) {
                if (n++ >= 6) break;
                sb.append("  - ").append(oneLine(e.getKey(), 90))
                        .append(" → ").append(oneLine(e.getValue(), 30)).append('\n');
            }
        }
        sb.append("已覆盖方向：").append(covered.isEmpty() ? "（无）" : tail(covered, 5)).append('\n');
        sb.append("待补搜：").append(missing.isEmpty() ? "（无）" : tail(missing, 5)).append('\n');
        sb.append("来源独立站点：").append(hosts).append("（下限 ").append(hostFloor).append("）\n");
        sb.append("预算：搜索 ").append(searchCalls).append('/').append(searchCap)
                .append(" · 打开 ").append(fetchCalls).append('/').append(fetchCap).append('\n');
        sb.append("规则：不要重复上面出现过的 query 或 URL；预算用完必须直接作答；"
                + "剩下没覆盖的方向优先补，但不要为了凑数抓无关页面。");
        return sb.toString();
    }

    public synchronized String summaryLine() {
        return "账本：搜 " + searchCalls + "/" + searchCap + " · 开 " + fetchCalls + "/" + fetchCap
                + " · 站点 " + hosts + " · 待补 " + missing.size();
    }

    // ---------------------------------------------------------------- 落盘与恢复

    /** 给自检/诊断用：暴露这份账本对应的文件。 */
    public File file() {
        return file;
    }

    private static File dir() {
        return new File(App.dir(), "ledger");
    }

    private static File fileFor(String question) {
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
    }

    private void restore() {
        try {
            if (!file.exists() || file.length() == 0) return;
            String text = readText(file);
            if (text.length() == 0) return;
            JSONObject o = new JSONObject(text);
            long updated = o.optLong("updated", 0L);
            long age = System.currentTimeMillis() - updated;
            if (updated <= 0 || age > ttlMs) {
                // 太旧的账本不再参与提示（同问题隔很久再问，本来就应该重新看资料）
                App.append("debug_ledger.txt", ts() + " 账本过旧（" + (age / 60000) + " 分钟），忽略");
                return;
            }
            JSONArray sa = o.optJSONArray("searches");
            for (int i = 0; sa != null && i < sa.length(); i++) searches.add(sa.getString(i));
            JSONObject oo = o.optJSONObject("opened");
            if (oo != null) {
                java.util.Iterator<String> it = oo.keys();
                while (it.hasNext()) {
                    String k = it.next();
                    opened.put(k, oo.optString(k));
                }
            }
            JSONArray ca = o.optJSONArray("covered");
            for (int i = 0; ca != null && i < ca.length(); i++) covered.add(ca.getString(i));
            JSONArray ma = o.optJSONArray("missing");
            for (int i = 0; ma != null && i < ma.length(); i++) missing.add(ma.getString(i));
            hosts = o.optInt("hosts", 0);
            restoredHistory = searches.size() > 0 || opened.size() > 0;
            if (restoredHistory) {
                App.append("debug_ledger.txt", ts() + " 恢复账本：搜 " + searches.size()
                        + " 条 · 开 " + opened.size() + " 条（预算重新计）");
            }
        } catch (Throwable t) {
            App.append("debug_ledger.txt", ts() + " 账本恢复失败：" + t);
        }
    }

    /** 上次写盘的内容。内容没变就不写，省掉每次打开页面都全量重写 JSON + 扫目录。 */
    private String lastSaved = "";

    private void save() {
        try {
            JSONObject o = new JSONObject();
            o.put("question", oneLine(question, 200));
            o.put("updated", System.currentTimeMillis());
            JSONArray sa = new JSONArray();
            for (String s : searches) sa.put(s);
            o.put("searches", sa);
            JSONObject oo = new JSONObject();
            for (java.util.Map.Entry<String, String> e : opened.entrySet()) {
                oo.put(e.getKey(), e.getValue());
            }
            o.put("opened", oo);
            JSONArray ca = new JSONArray();
            for (String s : covered) ca.put(s);
            o.put("covered", ca);
            JSONArray ma = new JSONArray();
            for (String s : missing) ma.put(s);
            o.put("missing", ma);
            o.put("hosts", hosts);
            String json = o.toString();
            if (json.equals(lastSaved)) return;
            dir().mkdirs();
            writeText(file, json);
            lastSaved = json;
            prune();
        } catch (Throwable ignored) {
        }
    }

    /** 只留最近 24 份，避免账本目录无限长。 */
    private static void prune() {        try {
            File[] fs = dir().listFiles();
            if (fs == null || fs.length <= 24) return;
            java.util.Arrays.sort(fs, new java.util.Comparator<File>() {
                public int compare(File a, File b) {
                    return Long.compare(b.lastModified(), a.lastModified());
                }
            });
            for (int i = 24; i < fs.length; i++) fs[i].delete();
        } catch (Throwable ignored) {
        }
    }

    private static String readText(File f) {
        StringBuilder sb = new StringBuilder();
        try (java.io.InputStreamReader r = new java.io.InputStreamReader(
                new java.io.FileInputStream(f), "UTF-8")) {
            char[] buf = new char[4096];
            int n;
            while ((n = r.read(buf)) > 0) sb.append(buf, 0, n);
        } catch (Throwable ignored) {
        }
        return sb.toString();
    }

    private static void writeText(File f, String text) {
        try (java.io.OutputStreamWriter w = new java.io.OutputStreamWriter(
                new java.io.FileOutputStream(f), "UTF-8")) {
            w.write(text);
            w.flush();
        } catch (Throwable ignored) {
        }
    }

    // ---------------------------------------------------------------- 小工具

    private static String tail(List<String> list, int n) {
        int from = Math.max(0, list.size() - n);
        StringBuilder sb = new StringBuilder();
        for (int i = from; i < list.size(); i++) {
            if (i > from) sb.append("； ");
            sb.append(oneLine(list.get(i), 60));
        }
        return sb.toString();
    }

    private static String oneLine(String s, int max) {
        if (s == null) return "";
        String t = s.replace('\n', ' ').replace('\r', ' ').trim();
        return t.length() > max ? t.substring(0, max) + "…" : t;
    }

    private static String ts() {
        return new SimpleDateFormat("MM-dd HH:mm:ss", Locale.CHINA).format(new Date());
    }

    /** URL 规范化：去掉 fragment 与常见追踪参数，避免同一页被当成两个。 */
    static String normalize(String url) {
        if (url == null) return "";
        String s = url.trim();
        int hash = s.indexOf('#');
        if (hash >= 0) s = s.substring(0, hash);
        int qm = s.indexOf('?');
        if (qm < 0) return s;
        String base = s.substring(0, qm);
        String qs = s.substring(qm + 1);
        StringBuilder keep = new StringBuilder();
        for (String kv : qs.split("&")) {
            String k = kv;
            int eq = kv.indexOf('=');
            if (eq >= 0) k = kv.substring(0, eq);
            String low = k.toLowerCase(Locale.ROOT);
            if (low.startsWith("utm_") || low.equals("spm") || low.equals("fbclid")
                    || low.equals("gclid") || low.equals("msclkid") || low.equals("ref")
                    || low.equals("from") || low.equals("share_token")) {
                continue;
            }
            if (keep.length() > 0) keep.append('&');
            keep.append(kv);
        }
        return keep.length() == 0 ? base : base + "?" + keep;
    }
}
