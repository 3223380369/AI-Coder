package com.codeagent.local;

import android.content.Context;

import java.io.File;
import java.text.SimpleDateFormat;
import java.util.Date;
import java.util.Locale;

/**
 * 模型加载诊断：把「为什么没加载起来」和「参数最后到底生效成多少」写成一份结构化记录。
 *
 * 起因：以前加载失败只把原生库的原话抛给用户（`failed to allocate ...`、`invalid magic`），
 * 用户看不懂，也不知道下一步该动哪里；参数又只有「设置里填的值」，看不出降级重试之后
 * 实际用的是多少。这份日志按 MobiInfer 的做法补两件事：
 *   1. 失败原因分类（文件缺失 / 权限 / 文件损坏 / 内存不够 / 后端不支持 / 超时 / 其他），
 *      每类给一句人话和一条能自己复现的动作；
 *   2. 每个关键参数写「请求值 → 解析值 → 生效值 → 来源」，来源包括「设置页」「自动降级」。
 *
 * 只写文件、不联网、不影响加载流程本身：任何一步出错都不往外抛。
 */
public final class LoadDiag {

    /** 日志文件名（设置 → 日志与自检 里能直接看）。 */
    public static final String LOG = "debug_load.txt";

    public static final String MISSING = "文件缺失";
    public static final String PERM = "没有读取权限";
    public static final String BAD_FILE = "文件不是完整的 gguf";
    public static final String CHECKSUM = "文件校验对不上";
    public static final String NO_MEM = "内存不够";
    public static final String NO_BACKEND = "推理库或指令集不支持";
    /** 架构不认识 / 这版 llama.cpp 没编进这个架构：文件是好的，缺的是推理库的能力。 */
    public static final String ARCH_UNSUPPORTED = "推理库不认识这个模型架构";
    public static final String TIMEOUT = "加载超时";
    public static final String OTHER = "其他";

    private LoadDiag() {
    }

    /**
     * 分类顺序很重要：先看文件本身（不存在 / 读不了 / 大小为 0），再看原生库的报错原文。
     * 同一句 `failed to load model`，可能是文件被删、也可能是内存不够，顺序反了就会指错方向。
     */
    public static String classify(String path, String raw) {
        File f = (path == null || path.length() == 0) ? null : new File(path);
        if (f == null || !f.exists() || f.length() <= 0) return MISSING;
        if (!f.canRead()) return PERM;
        String msg = raw == null ? "" : raw.toLowerCase(Locale.US);
        // 路径本身常带 .gguf 字样，拿整句去匹配关键字会把「架构不认识」误判成「文件坏了」，
        // 先把路径从待匹配文本里替掉，再看关键词。
        if (path != null && path.length() > 0) {
            msg = msg.replace(path.toLowerCase(Locale.US), "<path>");
        }
        // 架构不认识不是文件坏了：文件能读、张量表也在，是这版推理库没编进这个 arch。
        // 原话长这样：error loading model: unknown model architecture: 'aion'
        if (msg.contains("unknown model architecture") || msg.contains("unsupported model architecture")
                || msg.contains("architecture is not supported") || msg.contains("requires a gpu backend")) {
            return ARCH_UNSUPPORTED;
        }
        // 我们自己的完整性检查先拦下来的，优先认这一档：它比「gguf 坏了」更准确，
        // 因为能说清是「体积变了」还是「内容变了」。
        if (msg.contains("校验不通过") || msg.contains("校验值") || msg.contains("sha-256")
                || msg.contains("checksum") || msg.contains("hash mismatch")) {
            return CHECKSUM;
        }
        if (msg.contains("out of memory") || msg.contains("cannot allocate") || msg.contains("failed to allocate")
                || msg.contains("allocate") || msg.contains("bad_alloc")
                || msg.contains("enomem") || msg.contains("mmap") || msg.contains("no space left")
                || msg.contains("内存")) {
            return NO_MEM;
        }
        if (msg.contains("illegal instruction") || msg.contains("sigill") || msg.contains("dlopen")
                || msg.contains("cannot locate symbol") || msg.contains("unsatisfiedlink")
                || msg.contains("native") || msg.contains("library")) {
            return NO_BACKEND;
        }
        if (msg.contains("gguf") || msg.contains("magic") || msg.contains("unsupported version")
                || msg.contains("unknown model architecture") || msg.contains("tensor")
                || msg.contains("invalid") || msg.contains("corrupt") || msg.contains("bad file")) {
            return BAD_FILE;
        }
        if (msg.contains("timeout") || msg.contains("timed out") || msg.contains("超时")) return TIMEOUT;
        return OTHER;
    }

    /** 一句人话：说清这一类到底是什么情况，不甩术语。 */
    public static String advice(String cat, String path, int reqCtx, int effCtx) {
        File f = (path == null || path.length() == 0) ? null : new File(path);
        if (MISSING.equals(cat)) {
            return "这个路径下没有文件，或者文件是 0 字节。多半是文件被删/被移走，也可能是上次下载只写了一半。";
        }
        if (PERM.equals(cat)) {
            return "文件还在，但 App 读不到它。手机重装或更新后，系统的「所有文件访问」权限会被收回，"
                    + "这时模型看着在、就是打不开。";
        }
        if (BAD_FILE.equals(cat)) {
            return "文件读得开，但不是一份完整的 gguf：魔数、版本或张量表对不上，"
                    + "典型原因是下载中断、复制过程中被截断。";
        }
        if (CHECKSUM.equals(cat)) {
            return "这份文件和当初登记时的校验值不是同一份：体积对不上，或者体积一样但内容变了。"
                    + "常见原因是拷贝中途断了、被别的软件改过、存储写坏。";
        }
        if (NO_MEM.equals(cat)) {
            String kv = "";
            try {
                if (reqCtx > 0) {
                    int mb = ModelProfile.kvMbAt(reqCtx);
                    // 读不到模型结构时这里会是 0，宁可不说，也别写出「KV 0MB」这种自相矛盾的话
                    if (mb > 0) kv = "，这个上下文大约要 KV " + mb + "MB";
                }
            } catch (Throwable ignored) {
            }
            return "内存不够把权重和上下文一起装下" + kv + "。"
                    + (effCtx > 0 ? "已经按 " + effCtx + " 重试过仍失败。" : "");
        }
        if (NO_BACKEND.equals(cat)) {
            return "原生推理库没加载起来，或这台设备的指令集不支持这份 so（x86 模拟器上最常见，"
                    + "手机是 arm64 一般不会）。";
        }
        if (ARCH_UNSUPPORTED.equals(cat)) {
            return "文件本身是完整的 gguf，读得进来；是这版推理库不认识它的模型架构"
                    + "（新出的架构要先在 llama.cpp 里实现，我们这份是跟着上游编的）。";
        }
        if (TIMEOUT.equals(cat)) {
            return "加载时间超过了看门狗上限。大模型在慢存储上第一次加载确实会久，也可能是卡在读取上。";
        }
        return "原生库没给出能对上号的错误信息，下面是它的原话。";
    }

    /** 一条用户自己能做的动作；不是给开发者的调试说明。 */
    public static String repro(String cat, String path, int reqCtx) {
        if (MISSING.equals(cat)) {
            return "去「设置 → 模型文件管理」刷新一下列表，确认这个文件还在、体积正常；"
                    + "不在就重新下载或从电脑传一份。";
        }
        if (PERM.equals(cat)) {
            return "去「设置 → 模型与推理 → 模型存放位置」，点「去授权」把系统的『所有文件访问』打开，回来再发一次。";
        }
        if (BAD_FILE.equals(cat)) {
            return "重新下载或重新复制这个文件；有条件的话比对一下发布方给的 SHA-256。";
        }
        if (CHECKSUM.equals(cat)) {
            return "重新下载或重新导入这份模型；如果文件是你自己换过的，去「设置 → 模型与推理」点「重新校验」按现在这份重新登记。";
        }
        if (NO_MEM.equals(cat)) {
            int suggest = 8192;
            try {
                DeviceProfile d = App.ctx() == null ? null : new DeviceProfile(App.ctx());
                if (d != null) suggest = Math.max(2048, Math.min(16384, ModelProfile.maxCtxFor(d.availMb, d.totalMb)));
            } catch (Throwable ignored) {
            }
            return "把「设置 → 模型与推理」的上下文调到 " + Math.min(suggest, Math.max(2048, reqCtx / 2))
                    + " 左右，或换更小的量化（Q4 换 Q3、14B 换 7B）再试。";
        }
        if (NO_BACKEND.equals(cat)) {
            return "换一台 arm64 真机再试；模拟器上出现这条属于环境限制，不是模型坏了。";
        }
        if (ARCH_UNSUPPORTED.equals(cat)) {
            return "换一个架构被支持的模型（同尺寸的 Qwen / Llama / Gemma 都行）；"
                    + "这个架构要等推理库跟上上游之后才能用，重下这个文件没用。";
        }
        if (TIMEOUT.equals(cat)) {
            return "先把模型放到机身存储（不要放 SD 卡或网盘同步目录），再试一次；还是超时就换更小的模型。";
        }
        return "把这份日志（设置 → 日志与自检 → 加载诊断）整段发出来，再判断。";
    }

    /** 记录一次成功加载。 */
    public static void recordLoaded(Context ctx, String path, int reqCtx, int reqThreads,
                                    int effCtx, int effThreads, int batch, long ms) {
        try {
            StringBuilder b = new StringBuilder();
            b.append("=== ").append(now()).append(" 加载成功 用时 ").append(sec(ms)).append(" 秒 ===\n");
            b.append(fileLine(path)).append('\n');
            b.append(params(path, reqCtx, reqThreads, effCtx, effThreads, batch));
            b.append("模型结构：").append(safeProfile()).append('\n');
            b.append(memLine(ctx));
            App.append(LOG, b.toString());
        } catch (Throwable ignored) {
        }
    }

    /** 记录一次失败加载，返回给用户看的那段话（含分类、人话、怎么修）。 */
    public static String recordFailed(Context ctx, String path, int reqCtx, int reqThreads,
                                      int effCtx, int effThreads, long ms, String raw) {
        String cat = classify(path, raw);
        StringBuilder user = new StringBuilder();
        user.append("模型没加载起来 —— ").append(cat).append('\n')
                .append(advice(cat, path, reqCtx, effCtx)).append('\n')
                .append("怎么修：").append(repro(cat, path, reqCtx)).append('\n')
                .append("（细节在「设置 → 日志与自检 → 加载诊断」）");
        try {
            StringBuilder b = new StringBuilder();
            b.append("=== ").append(now()).append(" 加载失败 用时 ").append(sec(ms)).append(" 秒 ===\n");
            b.append(fileLine(path)).append('\n');
            b.append("分类：").append(cat).append('\n');
            b.append("原话：").append(brief(raw)).append('\n');
            b.append("怎么修：").append(repro(cat, path, reqCtx)).append('\n');
            b.append(params(path, reqCtx, reqThreads, effCtx, effThreads, 0));
            b.append(memLine(ctx));
            App.append(LOG, b.toString());
        } catch (Throwable ignored) {
        }
        return user.toString();
    }

    /** 最近一次记录（给设置页做「上次结果」摘要用），读不到就返回空串。 */
    public static String lastBlock(Context ctx) {
        try {
            File f = new File(App.dir(), LOG);
            if (!f.exists()) return "";
            java.io.RandomAccessFile raf = new java.io.RandomAccessFile(f, "r");
            try {
                long len = raf.length();
                long start = Math.max(0, len - 4096);
                byte[] buf = new byte[(int) (len - start)];
                raf.seek(start);
                raf.readFully(buf);
                String all = new String(buf, "UTF-8");
                int i = all.lastIndexOf("=== ");
                if (i < 0) return all.trim();
                return all.substring(i).trim();
            } finally {
                raf.close();
            }
        } catch (Throwable t) {
            return "";
        }
    }

    // ---------------------------------------------------------------- 内部

    private static String params(String path, int reqCtx, int reqThreads,
                                 int effCtx, int effThreads, int batch) {
        StringBuilder b = new StringBuilder("参数：\n");
        b.append("  上下文    请求 ").append(reqCtx).append("  生效 ").append(effCtx)
                .append("  来源 ").append(srcCtx(reqCtx, effCtx, path)).append('\n');
        b.append("  线程      请求 ").append(reqThreads).append("  生效 ").append(effThreads)
                .append("  来源 ").append(effThreads > 0 && effThreads != reqThreads ? "自动降级/夹取" : "设置页").append('\n');
        b.append("  批大小    请求 自动  生效 ").append(batch > 0 ? String.valueOf(batch) : "未知")
                .append("  来源 按线程与上下文推导").append('\n');
        return b.toString();
    }

    private static String srcCtx(int req, int eff, String path) {
        if (eff <= 0) return "未生效";
        if (eff == req) return "设置页";
        int nativeCap = 0;
        try {
            nativeCap = ModelProfile.ctxTrain;
        } catch (Throwable ignored) {
        }
        if (nativeCap > 0 && eff == nativeCap) return "自动夹到模型原生窗口";
        if (eff < req) return "自动降级重试";
        return "设置页";
    }

    private static String fileLine(String path) {
        StringBuilder b = new StringBuilder("文件：").append(path == null || path.length() == 0 ? "（空）" : path);
        try {
            File f = new File(path);
            if (f.exists()) {
                b.append("（").append(mb(f.length())).append(" MB，")
                        .append(new SimpleDateFormat("MM-dd HH:mm", Locale.US).format(new Date(f.lastModified())))
                        .append("）");
            } else {
                b.append("（不存在）");
            }
        } catch (Throwable ignored) {
        }
        return b.toString();
    }

    private static String memLine(Context ctx) {
        try {
            DeviceProfile d = new DeviceProfile(ctx != null ? ctx : App.ctx());
            return "内存：可用 " + d.availMb + " MB / 总 " + d.totalMb + " MB · 核数 " + d.cores;
        } catch (Throwable t) {
            return "内存：读不到";
        }
    }

    private static String safeProfile() {
        try {
            String s = ModelProfile.desc();
            return s == null || s.length() == 0 ? "读不到（不影响加载）" : s;
        } catch (Throwable t) {
            return "读不到（不影响加载）";
        }
    }

    private static String now() {
        return new SimpleDateFormat("yyyy-MM-dd HH:mm:ss", Locale.US).format(new Date());
    }

    private static String sec(long ms) {
        if (ms <= 0) return "0.0";
        return String.format(Locale.US, "%.1f", ms / 1000.0);
    }

    private static String mb(long bytes) {
        return String.format(Locale.US, "%.0f", bytes / 1024.0 / 1024.0);
    }

    private static String brief(String s) {
        if (s == null) return "";
        String t = s.trim().replace('\n', ' ');
        return t.length() > 500 ? t.substring(0, 500) + "…" : t;
    }
}
