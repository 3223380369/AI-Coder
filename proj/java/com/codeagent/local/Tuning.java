package com.codeagent.local;

import android.content.Context;

/**
 * 所有“跟机器有关”的参数集中在这里推导，代码里不再写死超时、条数、字符上限。
 *
 * 原则：
 * 1. 默认全部按 上下文长度 / 内存 / 核心数 推导，换到 32G 机器自动放宽；
 * 2. 用户在设置页显式填过的值优先（Prefs 里 0 表示“自动”）；
 * 3. 推导结果一律夹在安全区间内，避免小内存机被撑爆、大内存机被限死。
 */
public final class Tuning {

    private final Prefs prefs;
    public final DeviceProfile dev;

    public Tuning(Context ctx) {
        this.prefs = new Prefs(ctx);
        this.dev = new DeviceProfile(ctx);
    }

    public Tuning(Prefs p, DeviceProfile d) {
        this.prefs = p;
        this.dev = d;
    }

    private int ctx() {
        return Math.max(1024, prefs.i(Prefs.K_CTX, Prefs.DEF_CTX));
    }

    private int maxTok() {
        return Math.max(64, prefs.i(Prefs.K_MAXTOK, 2048));
    }

    /** 给 HTTP API 用：请求没带 num_predict 时按本地设置给一个默认值。 */
    public int maxTokens() {
        return maxTok();
    }

    private int threads() {
        return Math.max(1, prefs.i(Prefs.K_THREADS, 6));
    }

    /** 机器越大，允许的上限越高：不再用一套固定天花板把小机器和大机器一起限死。 */
    private int big() {
        long avail = dev.availMb, total = dev.totalMb;
        if (avail >= 12000 || total >= 30000) return 3;   // 24G/32G 级
        if (avail >= 7000 || total >= 15000) return 2;    // 12~16G 级
        if (avail >= 3500 || total >= 8000) return 1;     // 8G 级
        return 0;
    }

    private int hi(int base, int perLevel) {
        return base + perLevel * big();
    }

    /**
     * 单次生成的看门狗上限。默认 0 = 不设上限，由用户手动停止；
     * 不再按“怕等太久”替用户砍上下文或砍输出。
     */
    public int genTimeoutMs() {
        int manual = prefs.i(Prefs.K_GEN_TIMEOUT, 0);
        if (manual > 0) return Math.max(1000, manual);
        return 0;
    }

    /** 重复提问判定的时间窗：上下文越大，一段对话持续得越久，窗口跟着放大（不写死 30 分钟）。 */
    public int dedupMin() {
        int manual = prefs.i(Prefs.K_DEDUP_MIN, 0);
        if (manual > 0) return manual;
        return clamp(ctx() / 1024 + 8, 5, 240);   // 16K→24 分钟，32K→40 分钟
    }

    /** 单轮 RESEARCH 次数上限：大机器允许更多补搜，小机器收紧，避免一轮问答拖成十分钟。 */
    public int researchCap() {
        int manual = prefs.i(Prefs.K_RS_CALLS, 0);
        if (manual > 0) return manual;
        return clamp(1 + big(), 1, 5);          // 8G→2 · 16G→3 · 32G→4
    }

    /** 证据来源独立域名下限：低于它说明来源太集中，账本会记“待补搜”。 */
    public int minHosts() {
        return clamp(2 + big(), 2, 6);          // 8G→3 · 16G→4 · 32G→5
    }

    /** 工具结果回灌给模型的字符上限（超出会撑爆上下文）。 */
    public int toolOutputCap() {
        int manual = prefs.i(Prefs.K_TOOL_CAP, 0);
        if (manual > 0) return manual;
        return clamp(prefs.evidenceBudget() * 2, 3000, 30000);
    }

    /** 单页正文送入模型的上限（深读时每页抽多少字）。 */
    public int pageChars() {
        int manual = prefs.i(Prefs.K_PAGE_CHARS, 0);
        if (manual > 0) return manual;
        return clamp(prefs.evidenceBudget() / 3, 600, hi(4000, 3000));
    }

    /** SEARCH 之后深读几页正文。 */
    public int deepPages() {
        int manual = prefs.i(Prefs.K_DEEP_PAGES, 0);
        if (manual > 0) return manual;
        return clamp(prefs.drillPages() + 1, 1, hi(4, 2));
    }

    /** WebView 抽取正文的字符上限（JS 侧截断）。 */
    public int jsTextCap() {
        return clamp(prefs.evidenceBudget() * 2, 6000, 24000);
    }

    /** 抓一页的 HTTP 超时（搜索页另算）。 */
    public int fetchTimeoutMs() {
        int base = prefs.searchTimeout();
        return clamp(base + 4000, 10000, 60000);
    }

    /** 跑一段代码的超时：机器越快给的越短，避免无谓等待。 */
    public int runTimeoutMs() {
        int manual = prefs.i(Prefs.K_RUN_TIMEOUT, 0);
        if (manual > 0) return manual;
        return clamp(20000 + threads() * 6000, 30000, hi(300000, 120000));
    }

    /** 代码输出回灌上限。 */
    public int runOutputCap() {
        return clamp(8000 + threads() * 2500, 8000, hi(60000, 30000));
    }

    /** whisper 转写线程：比主模型轻，核多就多给，但别抢主推理的核（最多用一半）。 */
    public int asrThreads() {
        int half = Math.max(2, dev.cores / 2);
        return clamp(half, 2, hi(8, 4));
    }

    /** 原生音频（Omni 编码器）需要的临时内存下限：不够就不送音频，退回文字。 */
    public int audioGuardMb() {
        if (dev.availMb >= 8000 || dev.totalMb >= 16000) return 400;
        if (dev.availMb >= 4000) return 500;
        return 700;
    }

    /** 广告规则条数：按当前可用内存分档，剩得多就多注入；0 表示关掉规则层。 */
    public int adRules() {
        int manual = prefs.i(Prefs.K_AD_RULES, -1);
        if (manual >= 0) return manual;
        long avail = dev.availMb;
        long total = dev.totalMb;
        if (avail >= 12000 || total >= 30000) return 4000;
        if (avail >= 8000 || total >= 24000) return 2400;
        if (avail >= 5000 || total >= 12000) return 1600;
        if (avail >= 2500 || total >= 6000) return 900;
        return 400;
    }

    /** 历史保留条数：跟着上下文长度走，不再是固定 20 条。 */
    /**
     * 历史消息条数上限。
     * 以前按 ctx/1024+6 算，8192 上下文只有 14 条，一轮问答就占 2～3 条，等于隔一轮就要整块前移，
     * 提示词每两轮改一次头，增量缓存永远接不上。现在按「条数只防极端碎片，长度交给字符预算管」：
     * 中文正文的总量由 promptBudget() 控制，条数放宽到 24～80 之间。
     */
    public int maxMsgs() {
        return clamp(ctx() / 256 + 8, 24, hi(80, 80));
    }

    /** 单条历史消息的字符上限。 */
    public int capPerMsg() {
        int reserve = 1100;
        int room = ctx() - maxTok() - reserve;
        return clamp(room / 6, 1500, hi(6000, 6000));
    }

    /** 一轮对话可用的提示预算（除系统提示与本次输出之外的余量）。 */
    public int promptBudget() {
        return Math.max(1200, ctx() - maxTok() - 2600);
    }

    /** 知识库分块长度：内存大、上下文长就切大一点，减少 embedding 次数；小机切小保持命中率。 */
    public int kbChunk() {
        return clamp(400 + ctx() / 40, 400, 900);
    }

    /** 块间重叠：分块的 1/6 左右，保证跨块句子还能被检索到。 */
    public int kbOverlap() {
        return Math.max(60, kbChunk() / 6);
    }

    /** 单文件索引上限：按可用内存给，避免一次把几十兆代码全读进内存。 */
    public long kbMaxFile() {
        long mb = Math.max(1, dev.availMb / 8);
        return Math.min(8L * 1024 * 1024, mb * 1024 * 1024);
    }

    private static int clamp(long v, int lo, int hi) {
        if (v < lo) return lo;
        if (v > hi) return hi;
        return (int) v;
    }
}