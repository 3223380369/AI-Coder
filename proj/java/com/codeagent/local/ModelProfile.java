package com.codeagent.local;

/**
 * 模型真实结构 + 由它推导出来的内存预算。
 *
 * 原先所有 KV 估算都按「Qwen3-4B: 36 层 / 8 KV 头 / head_dim 128 → 76.5KB/token」写死，
 * 换成 9B 或者别的架构就会估错：估小了直接 OOM，估大了白白浪费上下文。
 * 这里改成模型加载后立刻读 llama.cpp 报出的真实层数 / KV 头数 / 头维 / 原生上下限 / 权重体积，
 * 再算每 token 的 KV 字节，换任何 gguf 都自动对得上。
 */
public final class ModelProfile {

    /** 是否已经有真实数据（未加载模型时为 false，调用方回退到保守估计）。 */
    public static volatile boolean known = false;
    public static volatile int layers = 0;
    public static volatile int kvHeads = 0;
    public static volatile int headDim = 0;
    /** K/V 各自的真实维度（GGUF 元数据口径）。为 0 表示老版本原生库没上报，回退 headDim×2。 */
    public static volatile int kLen = 0;
    public static volatile int vLen = 0;
    public static volatile int nHead = 0;
    public static volatile int embd = 0;
    public static volatile int ctxTrain = 0;
    public static volatile long sizeBytes = 0;
    public static volatile long params = 0;
    /** 这份结构数据是从哪个文件读出来的。空串表示未知（老版本/未加载）。 */
    public static volatile String path = "";

    /** 模型自带对话模板：识别出的类型（chatml/llama3/…）与原文长度。未读到时为 none。 */
    public static volatile String templateKind = "none";
    public static volatile int templateChars = 0;
    /** 模板里带图片/视频渲染分支 → 这是个多模态模型，纯文本对话容易跑偏。 */
    public static volatile boolean multimodal = false;

    /**
     * 这个模型文件的逐层结构（滑动窗口 / 线性层 / 投机层 / 状态维等）。
     * 有它就能按「真实每层怎么存缓存」算，而不是一条稠密公式套到底；
     * 没有就退回老公式，宁可保守也不瞎猜。
     */
    private static volatile GgufMeta plan = null;

    private ModelProfile() {
    }

    /** 解析 JNI 返回的 "layers|kvHeads|headDim|embd|ctxTrain|sizeBytes|params"。 */
    public static synchronized void parse(String raw) {
        if (raw == null || raw.trim().length() == 0) return;
        String[] p = raw.trim().split("\\|");
        if (p.length < 5) return;
        try {
            layers = Integer.parseInt(p[0].trim());
            kvHeads = Integer.parseInt(p[1].trim());
            headDim = Integer.parseInt(p[2].trim());
            embd = Integer.parseInt(p[3].trim());
            ctxTrain = Integer.parseInt(p[4].trim());
            if (p.length >= 6) sizeBytes = Long.parseLong(p[5].trim());
            if (p.length >= 7) params = Long.parseLong(p[6].trim());
            // 扩展字段：总头数 | K 维 | V 维（原生库新版本才有，老版本保持 0）
            if (p.length >= 8) nHead = Integer.parseInt(p[7].trim());
            if (p.length >= 9) kLen = Integer.parseInt(p[8].trim());
            if (p.length >= 10) vLen = Integer.parseInt(p[9].trim());
            known = layers > 0 && kvHeads > 0 && headDim > 0;
        } catch (Throwable ignored) {
        }
        App.append("debug_pipeline.txt", "[模型] " + desc());
    }

    public static synchronized void clear() {
        known = false;
        layers = kvHeads = headDim = embd = ctxTrain = 0;
        kLen = vLen = nHead = 0;
        sizeBytes = params = 0;
        path = "";
        templateKind = "none";
        templateChars = 0;
        multimodal = false;
        plan = null;
    }

    /** 挂上这个模型文件的逐层结构；传 null 等于卸下。 */
    public static void attachPlan(GgufMeta gm) {
        plan = (gm != null && MemPlan.canPlan(gm)) ? gm : null;
    }

    public static GgufMeta plan() {
        return plan;
    }

    /** 每 token 的 KV 字节：层数 × KV 头 × (K维+V维) × 每元素字节。 */
    public static int kvBytesPerToken() {
        if (!known) return 0;
        GgufMeta gm = plan;
        if (gm != null) {
            int v = MemPlan.perTokenKvBytes(gm);
            if (v > 0) return v;
        }
        long perElem = 17;                       // q8_0 每 32 个元素占 34 字节 → 1.0625B/元素，取整防低估
        // 有真实 K/V 维就按 (K+V) 算；没有（老 .so）才退化成 2×headDim
        long sumDim = (kLen > 0 && vLen > 0) ? (long) kLen + vLen
                : (kLen > 0 ? 2L * kLen : 2L * headDim);
        long bytes = (long) layers * kvHeads * sumDim * perElem / 16L;
        return (int) Math.min(Integer.MAX_VALUE, bytes);
    }

    /**
     * 给定当前可用内存/总内存，能开多大上下文（不超过模型原生上限）。
     * 口径：内存池取「当前可用」和「总内存 55%」的较大值（模型可能已加载，只看 avail 会把权重重复扣一次），
     * 再留 1GB 给系统/App、扣除权重体积、留 500MB 计算缓冲。
     */
    public static int maxCtxFor(long availMb, long totalMb) {
        if (!known) return 0;
        int cap = ctxTrain > 0 ? ctxTrain : 32768;
        // 有逐层结构就按真实层计划二分求解（滑窗层不涨、线性层不存 KV、计算缓冲也算进去）；
        // 没有就退回老口径，保证不会因为缺数据而算不出东西。
        GgufMeta gm = plan;
        if (gm != null) {
            long poolMb = Math.max(availMb, (long) (totalMb * 0.55));
            if (poolMb > 0) {
                int v = MemPlan.maxCtx(gm, poolMb, cap, 256, true);
                if (v > 0) return v;
                // 连最小可用上下文都放不下，就如实返回 0，交给上层提示换小模型
                return 0;
            }
        }
        int kv = kvBytesPerToken();
        if (kv <= 0) return 0;
        long weightMb = sizeBytes > 0 ? sizeBytes / (1024 * 1024) : 0;
        long poolMb = Math.max(availMb, (long) (totalMb * 0.55));
        long freeForKv = poolMb - 1000 - weightMb - 500;
        if (freeForKv <= 0) return 0;
        long byMem = freeForKv * 1024 * 1024 / kv;
        return (int) Math.max(0, Math.min(byMem, cap));
    }

    /** 老调用点：没有总内存时退回只按可用内存估算。 */
    public static int maxCtxFor(long availMb) {
        return maxCtxFor(availMb, 0);
    }

    /** 一行的自我说明，设置页与研究日志都用它，不再出现写死的型号口径。 */
    public static String desc() {
        if (!known) return "模型结构未知（未加载）";
        StringBuilder sb = new StringBuilder();
        sb.append(layers).append(" 层 · KV ").append(kvHeads).append(" 头 · 头维 ").append(headDim);
        if (kLen > 0 && vLen > 0 && kLen != vLen) sb.append("（K").append(kLen).append("/V").append(vLen).append("）");
        sb.append(" · ").append(embd).append(" 维 · 原生上限 ").append(ctxTrain);
        sb.append(" · 权重 ").append(sizeBytes / (1024 * 1024)).append("MB");
        sb.append(" · KV ").append(kvBytesPerToken() / 1024).append("KB/token");
        GgufMeta gm = plan;
        if (gm != null) {
            String more = MemPlan.layerSummary(gm);
            if (more.length() > 0) sb.append(" · ").append(more);
        }
        return sb.toString();
    }

    /** 某个上下文长度下 KV 缓存占多少 MB（设置页展示用）。 */
    public static int kvMbAt(int ctx) {
        GgufMeta gm = plan;
        if (gm != null) {
            long b = MemPlan.kvBytes(gm, ctx, 256);
            if (b > 0) return (int) (b / (1024 * 1024));
        }
        int kv = kvBytesPerToken();
        if (kv <= 0) return 0;
        return (int) ((long) kv * Math.max(1, ctx) / (1024 * 1024));
    }
}
