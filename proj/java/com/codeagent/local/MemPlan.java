package com.codeagent.local;

/**
 * 按「逐层真实结构」算内存和上下文上限。
 *
 * 为什么要它：以前只有一条公式「层数 × KV 头 × 头维 × 2 × 1.0625」，
 * 这条公式只对「每一层都存满 n_ctx 的全注意力稠密模型」成立。碰到现在常见的三类模型就估错：
 *
 *  1) 混合线性注意力（比如 qwen3.5 这类，每 4 层才有一层是全注意力）：另外 3 层根本不存 KV 缓存，
 *     老公式会把 KV 放大 4 倍，本来能开 12 万上下文，被误判成只能开 3 万。
 *  2) 滑动窗口注意力（gemma2 隔层、gemma3 六层里五层是滑窗）：滑窗层的缓存只跟窗口大小有关，
 *     跟 n_ctx 无关，老公式同样严重高估。
 *  3) 末尾带投机解码预测层、或者末尾几层复用前一层 KV 的模型：这些层不该算进主缓存。
 *
 * 另外老公式完全没算三样真实存在的东西：计算缓冲（跟批大小、前馈宽度、词表行数有关）、
 * 每 token 的非缓冲开销（实测每个词表项约 384 字节，12 个模型上都稳定）、以及循环层的固定状态内存。
 *
 * 这里的口径参考了开源实现（PocketPal 的 memoryEstimator）的做法，只保留我们这边用得到、
 * 而且 gguf 元数据里真能读到的部分：不猜、读不到就走保守回退。
 */
public final class MemPlan {

    /** 缓存按 256 个格子对齐分配，跟 llama.cpp 的实际分配粒度一致。 */
    private static final int CELL_PAD = 256;
    /** q8_0 每个元素 34/32 字节（我们 KV 缓存用的就是这个类型）。 */
    private static final int Q8_NUM = 17, Q8_DEN = 16;
    /** 权重之外，进程里还有一块跟词表大小正相关的常驻开销，实测每词表项约 384 字节。 */
    private static final long HEADROOM_PER_VOCAB = 384L;
    /** 预演结论留 5% 余量：算得刚好等于上限时，真加载常常差几百 MB 直接失败。 */
    private static final double MARGIN = 1.05;
    /** 系统 + 应用自身的保留内存。 */
    public static final long RESERVE_MB = 1000;
    /** 计算缓冲之外的突发余量。 */
    private static final long SPARE_MB = 500;

    private MemPlan() {
    }

    public static boolean canPlan(GgufMeta m) {
        return m != null && m.ok && m.layers > 0 && m.kvHeads >= 0 && m.embd > 0;
    }

    /** 层类型：0=全注意力（跑满 n_ctx）、1=滑窗、2=循环/线性（不存 KV）、3=不参与（复用前层或投机层）。 */
    private static final int GLOBAL = 0, SWA = 1, RECURRENT = 2, NONE = 3;

    private static int[] layerKinds(GgufMeta m) {
        int nextn = m.nextnPredict;
        int layers = (nextn > 0 && nextn < m.layers) ? m.layers - nextn : m.layers;
        int shared = m.sharedKvLayers;
        int firstShared = (shared > 0 && shared < m.layers) ? m.layers - shared : m.layers;
        int[] kinds = new int[layers];
        boolean hasSwa = m.slidingWindow > 0;
        for (int il = 0; il < layers; il++) {
            int heads = m.kvHeadsPerLayer != null && il < m.kvHeadsPerLayer.length
                    ? m.kvHeadsPerLayer[il] : m.kvHeads;
            boolean recurrent;
            if (m.recurrentPerLayer != null && il < m.recurrentPerLayer.length) {
                recurrent = m.recurrentPerLayer[il] > 0;
            } else if (m.fullAttnInterval > 0) {
                // 每 interval 层来一层全注意力，其余是线性层
                recurrent = (il + 1) % m.fullAttnInterval != 0;
            } else {
                recurrent = heads == 0;
            }
            int kind;
            if (recurrent) kind = RECURRENT;
            else if (heads == 0 || il >= firstShared) kind = NONE;
            else if (hasSwa && swaLayer(m, il)) kind = SWA;
            else kind = GLOBAL;
            kinds[il] = kind;
        }
        return kinds;
    }

    private static boolean swaLayer(GgufMeta m, int il) {
        if (m.swaPerLayer != null && il < m.swaPerLayer.length) return m.swaPerLayer[il] > 0;
        int period = m.swaPeriod;
        if (period <= 0) return false;
        return il % period < period - 1;
    }

    private static int headsAt(GgufMeta m, int il) {
        return m.kvHeadsPerLayer != null && il < m.kvHeadsPerLayer.length
                ? m.kvHeadsPerLayer[il] : m.kvHeads;
    }

    private static int padCells(long cells) {
        long v = (cells + CELL_PAD - 1) / CELL_PAD * CELL_PAD;
        return (int) Math.min(Integer.MAX_VALUE, Math.max(CELL_PAD, v));
    }

    /** 每 token 的 KV 字节（不对齐、不含计算缓冲）：设置页展示用，能直接跟老口径对比。 */
    public static int perTokenKvBytes(GgufMeta m) {
        if (!canPlan(m)) return 0;
        int[] kinds = layerKinds(m);
        long bytes = 0;
        for (int il = 0; il < kinds.length; il++) {
            if (kinds[il] != GLOBAL && kinds[il] != SWA) continue;
            long per = ((long) m.kLen + m.vLen) * Q8_NUM / Q8_DEN;
            bytes += headsAt(m, il) * per;
        }
        return (int) Math.min(Integer.MAX_VALUE, bytes);
    }

    /** 某个上下文长度下 KV 缓存总量；滑窗层按「窗口 + 一批」算，不按 n_ctx 算。 */
    public static long kvBytes(GgufMeta m, int nCtx, int ubatch) {
        if (!canPlan(m)) return 0;
        int[] kinds = layerKinds(m);
        long gCells = padCells(Math.max(1, nCtx));
        long sCells = m.slidingWindow > 0
                ? Math.min(gCells, padCells((long) m.slidingWindow + Math.max(1, ubatch)))
                : 0;
        long bytes = 0;
        for (int il = 0; il < kinds.length; il++) {
            if (kinds[il] != GLOBAL && kinds[il] != SWA) continue;
            long cells = kinds[il] == SWA ? sCells : gCells;
            long per = ((long) m.kLen + m.vLen) * Q8_NUM / Q8_DEN;
            bytes += cells * headsAt(m, il) * per;
        }
        return bytes;
    }

    /** 循环层（线性注意力 / 状态空间）的固定状态内存，跟上下文长度无关。 */
    public static long recurrentBytes(GgufMeta m) {
        if (!canPlan(m)) return 0;
        int[] kinds = layerKinds(m);
        int n = 0;
        for (int k : kinds) if (k == RECURRENT) n++;
        if (n == 0) return 0;
        long shortConv = m.shortconvLCache > 1
                ? (long) m.embd * (m.shortconvLCache - 1) : 0;
        long ssm = 0;
        if (m.ssmConvKernel > 0 && m.ssmStateSize > 0 && m.ssmInnerSize > 0) {
            int groups = Math.max(1, m.ssmGroupCount);
            ssm = (long) (m.ssmConvKernel - 1) * (m.ssmInnerSize + 2L * groups * m.ssmStateSize)
                    + (long) m.ssmStateSize * m.ssmInnerSize;
        }
        return (shortConv + ssm) * 4L * n;
    }

    /**
     * 计算缓冲：图里的中间张量 + 注意力矩阵（关掉閃存注意力时要整块物化）+ 掩码 + 输出行。
     * 手机上我们一直开着閃存注意力，只有明确关掉时才把注意力矩阵算进去。
     *
     * 输出行是最大的一块：底层按「词表 × 一批」预留输出缓冲，实测 0.8B（词表 24 万）在
     * 一批 128 时，输出缓冲 121MiB、掩码 8MiB、图 4.5MiB，加起来 131.76MiB，
     * 与这条公式算出来的 133.8MB 对得上（误差 3%）。一开始这里只按「词表 × 1」估，
     * 差了整整一百多 MB，属于会真 OOM 的低估，已按实测改正。
     */
    public static long computeBytes(GgufMeta m, int nCtx, int ubatch, boolean flashOn) {
        if (!canPlan(m)) return 0;
        int ub = Math.max(1, Math.min(ubatch, nCtx));
        int[] kinds = layerKinds(m);
        long gCells = padCells(Math.max(1, nCtx));
        long sCells = m.slidingWindow > 0 ? Math.min(gCells, padCells((long) m.slidingWindow + (long) ub)) : 0;
        boolean hasGlobal = false, hasSwa = false;
        for (int k : kinds) {
            if (k == GLOBAL) hasGlobal = true;
            if (k == SWA) hasSwa = true;
        }
        int feedForward = m.nff > 0 ? m.nff : 4 * m.embd;
        long graph = (2L * feedForward + 2L * m.embd) * ub * 4L;
        long maskCells = (hasGlobal || hasSwa) ? gCells + (hasSwa ? sCells : 0) : 0;
        long mask = maskCells * ub * (flashOn ? 2L : 4L);
        long attn = 0;
        if (!flashOn) {
            long largest = hasGlobal ? gCells : (hasSwa ? sCells : 0);
            attn = largest * Math.max(1, m.qHeads) * ub * 4L;
        }
        long logits = (long) Math.max(0, m.vocab) * ub * 4L;
        return graph + mask + attn + logits;
    }

    /** 加载这份模型并开到 nCtx 需要多少内存（含权重、含余量）。 */
    public static long needBytes(GgufMeta m, int nCtx, int ubatch, boolean flashOn) {
        long need = m.fileBytes
                + kvBytes(m, nCtx, ubatch)
                + recurrentBytes(m)
                + computeBytes(m, nCtx, ubatch, flashOn)
                + Math.max(0, m.vocab) * HEADROOM_PER_VOCAB;
        return (long) (need * MARGIN);
    }

    /**
     * 在给定可用内存里能开多大上下文：二分查找，不再用「线性反解」。
     * 因为计算缓冲和掩码也随上下文涨，线性解出来的值往往偏大，真加载就 OOM。
     */
    public static int maxCtx(GgufMeta m, long poolMb, int cap, int ubatch, boolean flashOn) {
        if (!canPlan(m)) return 0;
        long budget = (poolMb - RESERVE_MB) * 1024L * 1024L;
        if (budget <= 0) return 0;
        int hi = cap > 0 ? cap : (m.ctxTrain > 0 ? m.ctxTrain : 32768);
        if (hi > 262144) hi = 262144;
        if (needBytes(m, hi, ubatch, flashOn) <= budget) return hi;
        int lo = 0;
        while (lo < hi) {
            int mid = (lo + hi + 1) >>> 1;
            if (needBytes(m, mid, ubatch, flashOn) <= budget) lo = mid;
            else hi = mid - 1;
        }
        // 太小的上下文没有使用价值（连一条长指令都放不下），按 0 处理让上层走保守策略
        return lo < 512 ? 0 : lo;
    }

    /** 给设置页的一句人话：这模型哪些层存缓存、哪些层不存。 */
    public static String layerSummary(GgufMeta m) {
        if (!canPlan(m)) return "";
        int[] kinds = layerKinds(m);
        int g = 0, s = 0, r = 0, n = 0;
        for (int k : kinds) {
            if (k == GLOBAL) g++;
            else if (k == SWA) s++;
            else if (k == RECURRENT) r++;
            else n++;
        }
        StringBuilder sb = new StringBuilder();
        sb.append("全注意力 ").append(g).append(" 层");
        if (s > 0) sb.append(" · 滑窗 ").append(s).append(" 层");
        if (r > 0) sb.append(" · 线性/状态 ").append(r).append(" 层（不存 KV）");
        if (n > 0) sb.append(" · 复用/投机 ").append(n).append(" 层");
        return sb.toString();
    }
}
