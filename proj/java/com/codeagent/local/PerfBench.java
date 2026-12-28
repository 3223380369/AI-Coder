package com.codeagent.local;

import java.util.Locale;
import java.util.regex.Matcher;
import java.util.regex.Pattern;

/**
 * 性能与内存的对照验收（MobiInfer 研究报告第 3 批）。
 *
 * <p>要解决的问题是「说话要有底」：以前说「这版快一点」「内存够用」全靠感觉，
 * 改一次参数、换一次量化，谁也说不清到底快了多少、峰值吃多少。
 * 这里把口径固定下来——同一句话、同样的输出上限、温度 0、固定种子，
 * 冷跑一轮（刚加载完的第一轮，提示词要从头算）和热跑一轮（紧接着同一句，命中缓存），
 * 每轮记四项：首字延迟、生成速率、单步耗时、这一轮的峰值内存。
 *
 * <p>两轮都用固定输入，所以这一版和上一版、这台机器和那台机器可以直接摆在一起比。
 * 数字全部来自引擎自己的统计与系统可用内存采样，没有的就写「没测到」，不估算。
 */
public class PerfBench {

    public static final String LOG = "debug_perf.txt";

    /** 固定输入。改了它，历史数据就不能跟新的比，所以写死成常量，报告里也原样印出来。 */
    public static final String PROMPT = "用三句话说明什么是二分查找。";
    public static final int MAX_TOKENS = 96;
    public static final float TEMP = 0f;
    public static final float TOP_P = 0.9f;
    public static final int TOP_K = 40;
    public static final float REPEAT = 1.05f;
    public static final int SEED = 42;
    /** 一轮最多等多久，超了就中止并如实写「超时」，不拿半截数字当结果。 */
    public static final long TURN_TIMEOUT_MS = 180000L;

    /** 只认这几个动作，真实引擎和测试里的假引擎都实现它。 */
    public interface Engine {
        boolean loaded();

        void start(String prompt, int maxTokens, float temp, float topP, int topK, float repeat, int seed);

        String poll();

        boolean running();

        String stats();

        void cancel();
    }

    /** 可用内存采样，单位 MB。每轮取最低点，用来算这一轮的峰值占用。 */
    public interface Probe {
        long availMb();
    }

    /** 真引擎的适配器。 */
    public static final class Llm implements Engine {
        private final LlmEngine e;

        public Llm(LlmEngine e) {
            this.e = e;
        }

        public boolean loaded() {
            return e.isLoaded();
        }

        public void start(String p, int n, float t, float tp, int tk, float r, int s) {
            e.start(p, n, t, tp, tk, r, s);
        }

        public String poll() {
            return e.poll();
        }

        public boolean running() {
            return e.isRunning();
        }

        public String stats() {
            return e.stats();
        }

        public void cancel() {
            e.cancel();
        }
    }

    /** 一轮的结果。没测到的项保持 -1，报告里就写「没测到」。 */
    public static final class Turn {
        public boolean ok;
        public String why = "";
        public long firstTokenMs = -1;
        public long totalMs;
        public int chars;
        public int toks = -1;
        public double tps = -1;
        public long promptMs = -1;
        public long availStartMb;
        public long minAvailMb;
        public String stats = "";

        /** 峰值占用：这一轮里可用内存的最低点比开始时少掉多少。 */
        public long peakMb() {
            if (availStartMb <= 0 || minAvailMb <= 0 || minAvailMb > availStartMb) return -1;
            return availStartMb - minAvailMb;
        }

        /** 单步耗时：去掉预填充（提示）那段之后，平均每个 token 花多少毫秒。 */
        public double msPerToken() {
            if (toks <= 0) return -1;
            // 正常情况预填充耗时一定小于总时长；引擎报的数要是比总时长还大，
            // 说明这条统计本身不可信，那就按总时长算，不硬减出一个负数。
            long gen = (promptMs > 0 && promptMs < totalMs) ? totalMs - promptMs : totalMs;
            if (gen <= 0) return -1;
            return gen * 1.0 / toks;
        }
    }

    /**
     * 这台机器能不能跑本地推理。
     * 以前是按 SUPPORTED_ABIS 的名字一刀切（只认 arm64），x86_64 模拟器即使装了 lib/x86_64
     * 也一起被挡在门外。现在改成看原生库到底加载没加载成功：加载成功就允许实测，
     * 加载失败才说明这台机器确实没有可用的推理库。
     */
    public static String blockedWhy() {
        try {
            if (LlmEngine.NATIVE_OK) return "";
            String[] abis = android.os.Build.SUPPORTED_ABIS;
            String a = (abis != null && abis.length > 0) ? abis[0] : "";
            return "这台机器（" + a + "）上本地推理库没加载起来，性能实测没有意义。";
        } catch (Throwable t) {
            return "";
        }
    }

    /** 跑一轮：启动、等字、等到结束，全程采样可用内存。 */
    public static Turn turn(Engine e, Probe p, String prompt) {
        Turn t = new Turn();
        if (e == null || !e.loaded()) {
            t.why = "引擎里没有加载模型";
            return t;
        }
        t.availStartMb = p == null ? 0 : p.availMb();
        t.minAvailMb = t.availStartMb;
        long t0 = System.currentTimeMillis();
        e.start(prompt, MAX_TOKENS, TEMP, TOP_P, TOP_K, REPEAT, SEED);
        String last = "";
        while (true) {
            String snap = e.poll();
            if (snap != null && snap.length() > last.length()) {
                last = snap;
                if (t.firstTokenMs < 0) t.firstTokenMs = System.currentTimeMillis() - t0;
            }
            if (p != null) {
                long a = p.availMb();
                if (a > 0 && (t.minAvailMb <= 0 || a < t.minAvailMb)) t.minAvailMb = a;
            }
            if (!e.running()) break;
            if (System.currentTimeMillis() - t0 > TURN_TIMEOUT_MS) {
                e.cancel();
                t.why = "超过 " + (TURN_TIMEOUT_MS / 1000) + " 秒还没跑完，已中止";
                break;
            }
            try {
                Thread.sleep(50);
            } catch (InterruptedException ie) {
                t.why = "被打断";
                break;
            }
        }
        String fin = e.poll();
        if (fin != null && fin.length() > 0) last = fin;
        t.totalMs = System.currentTimeMillis() - t0;
        t.chars = last == null ? 0 : last.length();
        t.stats = e.stats() == null ? "" : e.stats();
        readStats(t);
        if (t.why.length() == 0 && t.chars == 0) t.why = "一个字都没出来";
        t.ok = t.why.length() == 0 && t.chars > 0;
        return t;
    }

    /** 从引擎的统计串里抠出真实数字：提示耗时、输出 token 数、每秒 token。抠不到就留 -1。 */
    public static void readStats(Turn t) {
        String s = t.stats;
        if (s == null || s.length() == 0) return;
        Matcher m = Pattern.compile("提示\\s*(\\d+)\\s*ms").matcher(s);
        if (m.find()) {
            try {
                t.promptMs = Long.parseLong(m.group(1));
            } catch (Throwable ignored) {
            }
        }
        // 统计串是「复用 2350 tok · 提示 820 ms · 120 tok · 7.3 tok/s」：
        // 第一段「复用」是这次接上的历史长度，不是本轮输出，所以有两段时取第二段。
        java.util.List<Integer> toks = new java.util.ArrayList<Integer>();
        m = Pattern.compile("(\\d+)\\s*tok(?![a-zA-Z/])").matcher(s);
        while (m.find()) {
            try {
                toks.add(Integer.valueOf(Integer.parseInt(m.group(1))));
            } catch (Throwable ignored) {
            }
        }
        if (toks.size() >= 2) t.toks = toks.get(1).intValue();
        else if (toks.size() == 1) t.toks = toks.get(0).intValue();
        m = Pattern.compile("([\\d.]+)\\s*tok/s").matcher(s);
        if (m.find()) {
            try {
                t.tps = Double.parseDouble(m.group(1));
            } catch (Throwable ignored) {
            }
        }
    }

    private static String num(double v, String unit) {
        if (v < 0) return "没测到" + (unit.length() > 0 ? "（引擎没报）" : "");
        return String.format(Locale.US, "%.2f", v) + unit;
    }

    private static String oneLine(String label, Turn t) {
        StringBuilder b = new StringBuilder();
        b.append(label).append("\n");
        if (!t.ok) {
            b.append("  没跑成：").append(t.why.length() > 0 ? t.why : "原因不明").append("\n");
            if (t.firstTokenMs >= 0)
                b.append("  已经等了 ").append(String.format(Locale.US, "%.2f", t.firstTokenMs / 1000.0)).append(" 秒还没出完\n");
            return b.toString();
        }
        b.append("  首字延迟 ").append(String.format(Locale.US, "%.2f", t.firstTokenMs < 0 ? 0.0 : t.firstTokenMs / 1000.0)).append(" 秒\n");
        b.append("  总时长 ").append(String.format(Locale.US, "%.2f", t.totalMs / 1000.0)).append(" 秒 · 输出 ")
                .append(t.chars).append(" 字");
        if (t.toks > 0) b.append(" / ").append(t.toks).append(" token");
        b.append("\n");
        b.append("  生成速率 ").append(num(t.tps, " token/秒")).append(" · 单步 ")
                .append(num(t.msPerToken(), " 毫秒/token")).append("\n");
        long peak = t.peakMb();
        if (peak >= 0)
            b.append("  峰值内存 +").append(peak).append(" MB（可用 ").append(t.availStartMb)
                    .append(" → ").append(t.minAvailMb).append(" MB）\n");
        else
            b.append("  峰值内存 没测到（这台机器读不到可用内存）\n");
        if (t.promptMs > 0)
            b.append("  其中预填充 ").append(t.promptMs).append(" 毫秒（引擎自报）\n");
        return b.toString();
    }

    /** 两份结果拼成一段人能直接读的报告，同时落日志。 */
    public static String report(String title, String paramsLine, Turn cold, Turn hot) {
        StringBuilder b = new StringBuilder();
        b.append("=== ").append(title).append("（固定输入，冷热两轮）===\n");
        b.append("时间：").append(new java.text.SimpleDateFormat("yyyy-MM-dd HH:mm:ss", Locale.CHINA)
                .format(new java.util.Date())).append("\n");
        if (paramsLine != null && paramsLine.length() > 0) b.append(paramsLine).append("\n");
        b.append("固定输入：「").append(PROMPT).append("」· 上限 ").append(MAX_TOKENS)
                .append(" token · 温度 0 · 种子 ").append(SEED).append("\n\n");
        b.append(oneLine("冷跑（刚加载完的第一轮，提示词从头算）", cold)).append("\n");
        b.append(oneLine("热跑（紧接着同一句，命中缓存）", hot)).append("\n");
        if (cold.ok && hot.ok) {
            StringBuilder d = new StringBuilder();
            if (cold.firstTokenMs >= 0 && hot.firstTokenMs >= 0) {
                double df = (cold.firstTokenMs - hot.firstTokenMs) / 1000.0;
                d.append("热跑首字").append(df >= 0 ? "快 " : "慢 ").append(String.format(Locale.US, "%.2f", Math.abs(df))).append(" 秒");
            }
            if (cold.tps > 0 && hot.tps > 0) {
                double dd = hot.tps - cold.tps;
                if (d.length() > 0) d.append("；");
                d.append("速率").append(dd >= 0 ? "高 " : "低 ").append(String.format(Locale.US, "%.2f", Math.abs(dd))).append(" token/秒");
            }
            if (d.length() > 0) b.append("两轮对比：").append(d).append("\n");
        }
        b.append("\n说明：四项指标全部来自这一轮的真实统计与内存采样；这次和上次比之前，先确认模型、上下文、线程、量化都一致。");
        String out = b.toString();
        App.append(LOG, out);
        return out;
    }
}
