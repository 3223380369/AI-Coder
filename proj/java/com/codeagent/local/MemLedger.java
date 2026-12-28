package com.codeagent.local;

import android.content.Context;

import java.io.File;
import java.util.Locale;

/**
 * 内存账本：把「这份模型要吃掉多少内存」拆成能对账的几项，而不是只报一个总数。
 *
 * <p>拆法（跟加载时真正分配的东西一一对应）：</p>
 * <pre>
 *   权重     —— 张量表逐层加出来的真实字节（不是拿文件大小蒙）
 *   KV 缓存  —— 按层类型算：全注意力层吃满上下文，滑窗层只吃窗口，线性层不存
 *   循环状态 —— MoE/线性注意力那类固定大小的状态块，跟上下文无关
 *   计算缓冲 —— 图、掩码、输出行（词表 × 批大小），关闪存注意力时还要加注意力矩阵
 *   词表常驻 —— 每个词表项约 384 字节
 *   余量     —— 5%：算得刚好等于上限时，真加载常常差几百 MB 直接失败
 * </pre>
 *
 * <p>结论只做两件事：跟「可用内存」比一次，给出「装得下 / 悬 / 装不下」；
 * 再二分算出这份内存最多能开多少上下文。数字读不到就明说读不到，不拿公式糊过去。</p>
 */
public final class MemLedger {

    private MemLedger() {
    }

    /** 账本里的一行。 */
    public static class Row {
        public String name;
        public long bytes;

        Row(String n, long b) {
            name = n;
            bytes = b;
        }
    }

    /** 引擎实际的批大小公式（与 LlmEngine.load 里那两行保持一致）。 */
    public static int batchOf(int nCtx, int threads) {
        int batch = Math.max(64, Math.min(Math.max(1, threads) * 32, 256));
        return Math.min(batch, Math.max(32, Math.max(1, nCtx) / 32));
    }

    /** 加载这份模型并开 nCtx 需要的总内存（MB），含 5% 余量。 */
    public static long needMb(GgufMeta m, int nCtx, int threads) {
        if (m == null || !m.ok) return 0;
        int ub = batchOf(nCtx, threads);
        // 我们一直开着闪存注意力（JNI 里写死 ENABLED），所以这里按开算
        long need = MemPlan.needBytes(m, nCtx, ub, true);
        return need / (1024 * 1024);
    }

    /** 把账本拼成一段能直接显示的文字。 */
    public static String report(Context ctx, Prefs p) {
        String path = p.modelPath();
        if (path == null || path.length() == 0) return "还没有选主模型。先到「模型与推理」选一个 .gguf。";
        File f = new File(path);
        if (!f.isFile()) return "模型文件不在了：" + path;
        GgufMeta gm = GgufMeta.read(path);
        if (!gm.ok) {
            return "读不到这份模型的结构（文件可能不完整）。\n文件：" + f.getName()
                    + "\n体积：" + Util.humanSize(f.length())
                    + "\n清单：" + ModelIntegrity.line(ModelIntegrity.check(f));
        }
        DeviceProfile dp = new DeviceProfile(ctx);
        int nCtx = Math.max(512, p.i(Prefs.K_CTX, Prefs.DEF_CTX));
        int th = Math.max(1, p.i(Prefs.K_THREADS, Math.max(2, dp.cores / 2)));
        int ub = batchOf(nCtx, th);

        GgufTensors ti = GgufTensors.read(f, gm.layers);
        long weightBytes = ti.ok ? ti.totalBytes : f.length();
        // 词表条数：metadata 里的 vocab_size 很多模型不写，退回去用词表数组的长度。
        int vocabN = gm.vocab > 0 ? gm.vocab : ti.vocabCount;
        long kv = MemPlan.kvBytes(gm, nCtx, ub);
        long rec = MemPlan.recurrentBytes(gm);
        long comp = MemPlan.computeBytes(gm, nCtx, ub, true);
        long vocab = (long) Math.max(0, vocabN) * 384L;
        long base = weightBytes + kv + rec + comp + vocab;
        long need = (long) (base * 1.05);
        long needMb = need / (1024 * 1024);

        StringBuilder b = new StringBuilder();
        b.append("模型：").append(f.getName()).append('\n');
        b.append("体积 ").append(Util.humanSize(f.length()))
                .append(" · ").append(gm.quant.length() > 0 ? gm.quant : "量化未知")
                .append(" · ").append(gm.layers).append(" 层 · 原生上限 ").append(gm.ctxTrain);
        if (vocabN > 0) b.append(" · 词表 ").append(vocabN);
        b.append('\n');
        b.append("清单：").append(ModelIntegrity.line(ModelIntegrity.check(f))).append('\n');
        b.append('\n').append("这次按 上下文 ").append(nCtx).append(" · ").append(th)
                .append(" 线程 · 批 ").append(ub).append(" 算：\n\n");

        b.append("  权重        ").append(mb(weightBytes)).append('\n');
        if (ti.ok) {
            b.append("              ").append(ti.count).append(" 个张量");
            if (ti.layerBytes.length > 0) {
                b.append("，每层平均 ").append(mb(ti.avgLayerBytes()));
                if (ti.fattestLayer >= 0) {
                    b.append("，最胖第 ").append(ti.fattestLayer).append(" 层 ").append(mb(ti.fattestBytes));
                }
            }
            b.append('\n');
            if (ti.nonLayerBytes > 0) {
                long other = ti.nonLayerBytes - ti.embedBytes - ti.outputBytes;
                if (other < 0) other = 0;
                b.append("              层外 ").append(mb(ti.nonLayerBytes));
                b.append("（词表矩阵 ").append(mb(ti.embedBytes));
                if (ti.outputBytes > 0) b.append("、输出头 ").append(mb(ti.outputBytes));
                if (other > 0) b.append("、其余 ").append(mb(other));
                b.append("）\n");
            }
        } else {
            b.append("              张量表没读到（").append(ti.note).append("），按文件体积估\n");
        }
        b.append("  KV 缓存     ").append(mb(kv)).append("（").append(MemPlan.layerSummary(gm)).append("）\n");
        if (rec > 0) b.append("  循环状态    ").append(mb(rec)).append('\n');
        b.append("  计算缓冲    ").append(mb(comp)).append("（图 + 掩码 + 输出行）\n");
        if (vocabN > 0) {
            b.append("  词表常驻    ").append(mb(vocab)).append("（").append(vocabN).append(" 条）\n");
        } else {
            b.append("  词表常驻    没读到词表条数，这一项按 0 算（实际有几十 MB）\n");
        }
        b.append("  5% 余量     ").append(mb(need - base)).append('\n');
        b.append("  ─────────────────\n");
        b.append("  合计        ").append(mb(need)).append('\n');
        b.append('\n');
        b.append("内存：可用 ").append(dp.availMb).append("MB / 总 ").append(dp.totalMb)
                .append("MB，系统与自身预留 ").append(MemPlan.RESERVE_MB).append("MB\n");

        long free = dp.availMb - MemPlan.RESERVE_MB;
        if (free <= 0) {
            free = 0;
        }
        String verdict;
        if (needMb <= free * 8 / 10) {
            verdict = "装得下，还有 " + (free - needMb) + "MB 余量";
        } else if (needMb <= free) {
            verdict = "能装下但很紧（只剩 " + Math.max(0, free - needMb) + "MB），后台别开别的重活";
        } else {
            verdict = "装不下：差 " + (needMb - free) + "MB";
        }
        b.append("结论：").append(verdict).append('\n');

        int maxCtx = MemPlan.maxCtx(gm, dp.availMb, gm.ctxTrain, ub, true);
        b.append("这份内存最多能开 ").append(maxCtx > 0 ? String.valueOf(maxCtx) : "不到 512")
                .append(" 上下文");
        if (maxCtx > 0 && nCtx > maxCtx) {
            b.append("，现在设的 ").append(nCtx).append(" 已超了");
        } else if (maxCtx > 0) {
            b.append("，现在设的 ").append(nCtx).append(" 在范围内");
        }
        b.append('\n');

        int calib = p.i(Prefs.K_MEM_CALIB_MB, 0);
        String calibNote = p.str(Prefs.K_MEM_CALIB_NOTE, "");
        if (calib > 0) {
            b.append("本机实测：最大成功加载过 ").append(calib).append("MB");
            if (calibNote.length() > 0) b.append("（").append(calibNote).append("）");
            b.append('\n');
            if (need > calib) {
                b.append("          这次比那个还多 ").append(need - calib).append("MB，风险偏高\n");
            } else {
                b.append("          这次比它还少 ").append(calib - need).append("MB\n");
            }
        } else {
            b.append("本机实测：还没有成功加载记录，上面全是按结构算的预估值\n");
        }

        if (!ti.ok) b.append("\n注：张量表没读到，权重是按文件体积算的，可能偏大或偏小。\n");
        return b.toString();
    }

    /** 加载成功后记一笔校准：这份内存我们真的装下过。 */
    public static void rememberSuccess(Prefs p, GgufMeta m, String name, int nCtx, int threads, long availMb) {
        try {
            if (m == null || !m.ok) return;
            long need = needMb(m, nCtx, threads);
            if (need <= 0) return;
            int old = p.i(Prefs.K_MEM_CALIB_MB, 0);
            if (need <= old) return;
            p.setI(Prefs.K_MEM_CALIB_MB, (int) Math.min(Integer.MAX_VALUE, need));
            p.setStr(Prefs.K_MEM_CALIB_NOTE, name + " · " + nCtx + " 上下文 · " + threads
                    + " 线程 · 加载时可用 " + availMb + "MB");
            App.append("debug_load.txt", "[预算校准] 成功加载 " + name + " 需 " + need + "MB（可用 " + availMb + "MB）");
        } catch (Throwable ignored) {
        }
    }

    private static String mb(long bytes) {
        return String.format(Locale.US, "%d MB", bytes / (1024 * 1024));
    }
}
