package com.codeagent.local;

import android.content.Context;

import java.io.File;
import java.util.ArrayList;
import java.util.Arrays;
import java.util.List;

/**
 * 主模型「合不合适」的评估。
 *
 * 全部结论都由真实数字算出来，不写死任何型号口径：
 *  - 结构：模型已加载就用 llama.cpp 报的层数/KV 头/头维/原生上限；没加载就直接读 gguf 头部
 *    的 metadata（GgufMeta），所以设置页在「待加载」状态下也能说准话；
 *  - 内存：按「可用内存 − 系统预留 − 权重 − 计算缓冲」算这份 KV 还能撑多少上下文；
 *  - 类型：多模态只看「模板里真有 image/video 分支」或「真挂了视觉投影器」，
 *    代码模型只看名字里的 coder/code/deepseek 这类标识，判断不到就明说判断不到；
 *  - 建议：同目录里逐个读 gguf 头打分，谁比当前更合适就点名谁；一个都没有时，
 *    按剩余内存反推「最多还能上多大的模型」，而不是抄一句固定话术。
 */
public final class ModelCheck {

    public static class Result {
        public int stars = 3;
        public String verdict = "";
        public String body = "";
        public String advice = "";
    }

    /** 一个候选模型的结构事实 + 按同一套口径算出来的分数。 */
    private static class Cand {
        String name;
        int mb;
        int layers;
        int kv;
        int nativeCtx;
        String tpl = "none";
        String quant = "";
        boolean multimodal;
        boolean coder;
        int stars;
    }

    public static Result assess(Context ctx, Prefs p) {
        Result r = new Result();
        String path = p.modelPath();
        if (path == null || path.length() == 0) {
            r.stars = 1;
            r.verdict = "未设置主模型";
            r.body = "还没有选主模型，先去「模型管理」把某个 gguf 设为主模型。";
            r.advice = "本机内存 " + new DeviceProfile(ctx).totalMb + "MB，先挑体积小于它的指令模型。";
            return r;
        }
        File f = new File(path);
        String name = f.getName();
        String low = name.toLowerCase(java.util.Locale.US);
        long sizeMb = (f.exists() ? f.length() : 0) / (1024 * 1024);

        GgufMeta gm = GgufMeta.read(path);
        // 已加载且确实是同一个文件时才信运行时数据，避免拿上一个模型的结构去评新模型。
        // 先比路径（ModelProfile 现在会记下结构属于哪个文件），路径未知才退回体积±5% 的旧判据。
        boolean loaded = ModelProfile.known && ModelProfile.sizeBytes > 0 && f.exists()
                && (ModelProfile.path.length() > 0
                        ? ModelProfile.path.equals(f.getAbsolutePath())
                        : Math.abs(ModelProfile.sizeBytes - f.length()) < f.length() / 20);
        int layers = loaded ? ModelProfile.layers : gm.layers;
        int kv = loaded ? ModelProfile.kvBytesPerToken() : gm.kvBytesPerToken();
        int kvHeads = loaded ? ModelProfile.kvHeads : gm.kvHeads;
        int headDim = loaded ? ModelProfile.headDim : gm.headDim;
        int nativeCtx = loaded ? ModelProfile.ctxTrain : gm.ctxTrain;
        String tpl = loaded ? ModelProfile.templateKind : gm.templateKind;
        String quant = gm.quant;
        boolean tplMulti = (loaded && ModelProfile.multimodal) || gm.multimodal;

        boolean audio = low.contains("whisper") || low.endsWith(".bin") || low.contains("tts");
        boolean embed = low.contains("bge") || low.contains("embed") || low.contains("gte") || low.contains("rerank");
        boolean coder = low.contains("coder") || low.contains("code") || low.contains("deepseek")
                || low.contains("starcoder") || low.contains("codestral");

        // 真挂了视觉投影器才算「多模态在用」：光名字像 VL 但没挂 mmproj，加载时也不会走视觉分支
        String mmPath = p.str(Prefs.K_MMPROJ, "");
        boolean visionBound = p.b(Prefs.K_VISION, false) && mmPath.length() > 0 && new File(mmPath).exists();
        long mmMb = visionBound ? new File(mmPath).length() / (1024 * 1024) : 0;
        String mmFam = visionBound ? familyOf(new File(mmPath).getName()) : "";
        String mainFam = familyOf(name);
        // 文件名能看出系列时，投影器和主模型不同系列 = 视觉加载会失败（文本仍然能跑）
        boolean mmMismatch = visionBound && mmFam.length() > 0 && mainFam.length() > 0 && !mmFam.equals(mainFam);
        boolean mm = tplMulti || visionBound;

        // 两个默认值必须和真实运行值一致：以前这里默认 0，设置页会出现「上下文 0 / 0 线程」，
        // 而实际跑的是 8192 和半个核数，等于给用户看了一组假的运行参数。
        DeviceProfile dp = new DeviceProfile(ctx);
        int nCtx = p.i(Prefs.K_CTX, Prefs.DEF_CTX);
        int nThreads = p.i(Prefs.K_THREADS, Math.max(2, dp.cores / 2));
        int kvMb = kv > 0 ? (int) ((long) kv * Math.max(1, nCtx) / (1024 * 1024)) : 0;
        int maxCtx = ctxCap(dp.availMb, dp.totalMb, sizeMb, kv, nativeCtx);
        int ctxFloor = 8192;

        // 基线 4 星 = 「能加载、有对话模板、上下文装得下」这类硬条件都过关；
        // 每踩一个实测出来的短板扣 1 星，带 Coder/Code 标识的专用模型加 1 星。
        // 不再从 3 星起步：那样一个毫无短板的 4B Q8 永远只有 3 星，等于把结论写死。
        int stars = 4;
        List<String> goods = new ArrayList<String>();
        List<String> issues = new ArrayList<String>();

        if (audio) {
            stars = 1;
            issues.add("这是语音/声学模型（" + name + "），不是对话模型，设成主模型没法对话");
        } else if (embed) {
            stars = 1;
            issues.add("这是向量嵌入模型（" + name + "），只输出向量，不能当对话主模型");
        } else {
            if (mm) {
                stars -= 1;
                issues.add("多模态分支是真开着的（" + (visionBound ? "挂了投影器 " + new File(mmPath).getName()
                        + " " + mmMb + "MB" : "模板里含 image/video 分支")
                        + "），纯文本写代码时图像 token 会和正文抢上下文");
                if (mmMismatch) {
                    issues.add("投影器属于 " + mmFam + " 系列，主模型是 " + mainFam
                            + " 系列，两者不是同一套：文本能跑，视觉一用就会初始化失败");
                }
            }
            if (nativeCtx > 0 && nativeCtx < ctxFloor) {
                stars -= 1;
                issues.add("模型原生上下文只有 " + nativeCtx + "，多轮 + 检索材料会被截断");
            } else if (nativeCtx >= ctxFloor) {
                goods.add("原生上下文 " + nativeCtx + "，够多轮对话与检索证据");
            }
            if (sizeMb < 1500) {
                stars -= 2;
                issues.add("权重只有 " + sizeMb + "MB，复杂项目改写容易漏改、长链推理会飘");
            } else if (sizeMb < 2200) {
                stars -= 1;
                issues.add("权重 " + sizeMb + "MB 属小模型档，单文件改写够用，跨文件重构容易漏");
            } else if (sizeMb >= 2500) {
                goods.add("权重 " + sizeMb + "MB，属于能扛住整文件改写量级");
            }
            if (maxCtx > 0 && nCtx > maxCtx) {
                stars -= 1;
                issues.add("现在开 " + nCtx + "，按可用内存 " + dp.availMb + "MB 只撑得住 " + maxCtx + "，有 OOM 风险");
            } else if (maxCtx > 0 && nCtx >= ctxFloor) {
                goods.add("上下文 " + nCtx + " 在内存预算内（KV 约 " + kvMb + "MB）");
            }
            if ("none".equals(tpl)) {
                stars -= 1;
                issues.add("没读到对话模板，多轮格式可能不稳（会退化成纯文本拼接）");
            } else {
                goods.add("自带 " + tpl + " 对话模板，多轮格式稳");
            }
            if (nThreads > dp.cores) {
                stars -= 1;
                issues.add("线程 " + nThreads + " 超过物理核 " + dp.cores + "，会互相抢核反而更慢");
            }
            if (coder) {
                stars += 1;
                goods.add("名字带 Coder/Code 标识，代码任务通常更对口");
            }
            if (dp.availMb > 0 && sizeMb > dp.availMb) {
                stars -= 1;
                issues.add("权重 " + sizeMb + "MB 已经大于当前可用 " + dp.availMb + "MB，加载会失败或频繁被杀");
            }
        }
        if (stars < 1) stars = 1;
        if (stars > 5) stars = 5;
        // 「装不下 / 结构不对」是硬伤，说「不合适」；只是小模型档、能跑但能力有限，
        // 不能也写成「不合适」——否则正在正常回答的这个模型会被自己的评估页判死。
        boolean hardFail = audio || embed
                || (dp.availMb > 0 && sizeMb > dp.availMb)
                || (nativeCtx > 0 && nativeCtx < ctxFloor);

        StringBuilder sb = new StringBuilder();
        sb.append("主模型：").append(name).append(" · ").append(sizeMb).append("MB")
                .append(quant.length() > 0 ? " · " + quant : "").append("\n");
        sb.append("结构：").append(layers > 0 ? layers + " 层 · KV " + kvHeads + " 头 · 头维 " + headDim
                + " · 原生上限 " + nativeCtx + (gm.vocab > 0 ? " · 词表 " + gm.vocab : "")
                + " · KV " + (kv / 1024) + "KB/token" : "gguf 头没读到（文件不完整？）").append("\n");
        sb.append("运行：上下文 ").append(nCtx).append(" · ").append(nThreads).append(" 线程")
                .append(" · 内存可用 ").append(dp.availMb).append("/").append(dp.totalMb).append("MB")
                .append(" · ").append(dp.cores).append(" 核").append("\n");
        sb.append("预算：KV ").append(kvMb).append("MB · 权重 ").append(sizeMb).append("MB · 这份内存最多撑 ")
                .append(maxCtx > 0 ? String.valueOf(maxCtx) : "?").append(" 上下文").append("\n");
        if (visionBound) sb.append("视觉投影器：").append(new File(mmPath).getName()).append(" · ").append(mmMb).append("MB\n");
        r.body = sb.toString();

        StringBuilder adv = new StringBuilder();
        for (String s : goods) adv.append("· ").append(s).append("\n");
        for (String s : issues) adv.append("· ").append(s).append("\n");
        if (maxCtx > 0 && nCtx > maxCtx) {
            adv.append("· 先把上下文降到 ").append(maxCtx).append("（权重 + KV 才落在可用内存内）\n");
        } else if (maxCtx > 0 && nCtx < Math.min(maxCtx, nativeCtx > 0 ? nativeCtx : maxCtx)) {
            adv.append("· 还有余量，可以提到 ").append(Math.min(maxCtx, nativeCtx > 0 ? nativeCtx : maxCtx)).append("\n");
        }
        if (visionBound) {
            adv.append("· 纯文本任务建议在「模型与推理」里关掉视觉，省下 ").append(mmMb).append("MB 投影器和图像 token\n");
        }
        String better = betterThan(ctx, dp.availMb, thisCand(name, sizeMb, layers, kv, nativeCtx, tpl, quant, mm, coder, stars));
        if (better != null) {
            adv.append("· 同目录里更合适的：").append(better).append("\n");
        } else {
            int maxWeight = weightCap(dp.availMb, dp.totalMb, kv, ctxFloor);
            adv.append("· 本机没有比它更合适的现成模型；按可用 ").append(dp.availMb)
                    .append("MB 反推，新模型权重要 ≤ ").append(maxWeight).append("MB（8192 上下文 + 计算缓冲已扣除），")
                    .append("即 4B 的 Q6/Q8 或 7B 的 Q4_K_M 量级\n");
        }
        if (adv.length() == 0) adv.append("· 没测到明显短板\n");
        r.advice = adv.toString();

        String[] starTxt = {"", "★☆☆☆☆", "★★☆☆☆", "★★★☆☆", "★★★★☆", "★★★★★"};
        String grade;
        if (stars >= 5) grade = "很合适";
        else if (stars == 4) grade = "合适";
        else if (stars == 3) grade = issues.size() > 0 ? "能用但有短板" : "能用";
        else if (hardFail) grade = (stars == 2) ? "不太合适" : "不合适";
        else grade = "能跑但吃力（小模型档：单文件改写可用，跨文件重构容易漏）";
        r.verdict = starTxt[stars] + " · " + grade;
        r.stars = stars;
        return r;
    }

    /** 启动时按「真实模型结构 + 当前可用内存」把上下文收口，避免自动匹配把 4G 权重的模型顶到 16k。 */
    public static int clampCtx(Context ctx, Prefs p) {
        String path = p.modelPath();
        if (path == null || path.length() == 0) return p.i(Prefs.K_CTX, Prefs.DEF_CTX);
        File f = new File(path);
        GgufMeta gm = GgufMeta.read(path);
        if (!gm.ok) return p.i(Prefs.K_CTX, Prefs.DEF_CTX);
        DeviceProfile dp = new DeviceProfile(ctx);
        int cur = p.i(Prefs.K_CTX, Prefs.DEF_CTX);
        int cap = ctxCap(dp.availMb, dp.totalMb, f.length() / (1024 * 1024), gm.kvBytesPerToken(), gm.ctxTrain);
        if (cap <= 0 || cur <= cap) return cur;
        int[] ladder = {2048, 3072, 4096, 6144, 8192, 12288, 16384, 20480, 24576, 32768};
        int pick = 2048;
        for (int v : ladder) {
            if (v <= cap) pick = v;
        }
        // 不再偷偷改用户的上下文设置。参数是用户自己定的，这里只算出一个「撑得住」的建议值，
        // 记一条日志，设置页会照着这条提示把按钮亮出来让人自己决定。
        App.append("debug_pipeline.txt", "[上下文] " + new File(path).getName() + " 权重 "
                + (f.length() / (1024 * 1024)) + "MB · KV " + (gm.kvBytesPerToken() / 1024)
                + "KB/token · 可用 " + dp.availMb + "MB → 这份内存最多 " + cap
                + "，当前设置 " + cur + "（超出，建议降到 " + pick + "，未自动修改）");
        return cur;
    }

    private static Cand thisCand(String name, long sizeMb, int layers, int kv, int nativeCtx,
                                 String tpl, String quant, boolean mm, boolean coder, int stars) {
        Cand c = new Cand();
        c.name = name;
        c.mb = (int) sizeMb;
        c.layers = layers;
        c.kv = kv;
        c.nativeCtx = nativeCtx;
        c.tpl = tpl;
        c.quant = quant;
        c.multimodal = mm;
        c.coder = coder;
        c.stars = stars;
        return c;
    }

    /** 从文件名里认模型系列（只用来判断投影器和主模型是不是同一套，认不出就返回空）。 */
    private static String familyOf(String n) {
        String s = n.toLowerCase(java.util.Locale.US);
        String[] keys = {"qwen3.5", "qwen3", "qwen2.5-vl", "qwen2.5", "qwen2", "llama3", "llama",
                "gemma", "phi", "deepseek", "mistral", "minicpm", "internvl", "glm"};
        for (String k : keys) {
            if (s.contains(k)) {
                if ("qwen3".equals(k) && s.contains("qwen3.5")) continue;
                return k;
            }
        }
        return "";
    }

    /** 同目录里挑一个比当前分数更高、且按 8192 上下文装得下的模型。 */
    private static String betterThan(Context ctx, long availMb, Cand cur) {
        // 以前只看 filesDir/models 一层、最多 8 个候选，模型放在子目录或超过 8 个就永远「没有更合适的」。
        // 现在用 ModelPlan.searchDirs（App 目录 + Download / Download/gguf / Documents / 外部 models），
        // 自己拷进来的模型也算候选——「同目录里更合适的」这句话不能只对 App 自己下过的文件成立。
        List<File> all = new ArrayList<File>();
        for (File d : ModelPlan.searchDirs(ctx)) collectModels(d, 0, all);
        List<Cand> list = new ArrayList<Cand>();
        List<File> pre = new ArrayList<File>();
        for (File f : all) {
            if (f.getName().equals(cur.name)) continue;
            pre.add(f);
        }
        final long aim = availMb;
        java.util.Collections.sort(pre, new java.util.Comparator<File>() {
            public int compare(File a, File b) {
                long da = Math.abs(a.length() / (1024 * 1024) - aim);
                long db = Math.abs(b.length() / (1024 * 1024) - aim);
                return Long.compare(da, db);
            }
        });
        final long budgetMs = 2500;
        long t0 = System.currentTimeMillis();
        int read = 0;
        for (File f : pre) {
            if (++read > 4 && System.currentTimeMillis() - t0 > budgetMs) break;
            GgufMeta m = GgufMeta.read(f.getAbsolutePath());
            if (!m.ok) continue;
            String tp = m.templateKind;
            boolean mm = m.multimodal;
            String low = f.getName().toLowerCase(java.util.Locale.US);
            boolean coder = low.contains("coder") || low.contains("code") || low.contains("deepseek");
            int mb = m.sizeMb();
            int kv = m.kvBytesPerToken();
            int wantCtx = 8192;
            if (m.ctxTrain > 0 && m.ctxTrain < wantCtx) wantCtx = m.ctxTrain;
            int s = quickScore(mb, m.layers, wantCtx, m.ctxTrain, tp, mm, coder, availMb, kv);
            Cand c = new Cand();
            c.name = f.getName();
            c.mb = mb;
            c.layers = m.layers;
            c.kv = kv;
            c.nativeCtx = m.ctxTrain;
            c.tpl = tp;
            c.quant = m.quant;
            c.multimodal = mm;
            c.coder = coder;
            c.stars = s;
            if (s > cur.stars) list.add(c);
        }
        if (list.isEmpty()) return null;
        java.util.Collections.sort(list, new java.util.Comparator<Cand>() {
            public int compare(Cand a, Cand b) {
                if (a.stars != b.stars) return b.stars - a.stars;
                return b.mb - a.mb;
            }
        });
        StringBuilder sb = new StringBuilder();
        for (int i = 0; i < Math.min(2, list.size()); i++) {
            Cand c = list.get(i);
            if (i > 0) sb.append("；");
            sb.append(c.name).append("（").append(c.mb).append("MB · ")
                    .append(c.layers).append(" 层 · 原生 ").append(c.nativeCtx)
                    .append(c.quant.length() > 0 ? " · " + c.quant : "")
                    .append(c.multimodal ? " · 含视觉分支" : "")
                    .append(" · ").append(c.stars).append("★）");
        }
        return sb.toString();
    }

    /** 递归收集 models 目录下的候选权重（跳过投影器 / 向量 / whisper），深度与模型管理页一致。 */
    private static void collectModels(File dir, int depth, List<File> out) {
        if (dir == null || depth > 4) return;
        File[] fs = dir.listFiles();
        if (fs == null) return;
        for (File f : fs) {
            if (f.isDirectory()) {
                collectModels(f, depth + 1, out);
                continue;
            }
            String low = f.getName().toLowerCase(java.util.Locale.US);
            if (!low.endsWith(".gguf")) continue;
            if (low.contains("mmproj")) continue;
            if (low.contains("embed") || low.contains("bge") || low.contains("gte")
                    || low.contains("m3e") || low.contains("text2vec") || low.contains("whisper")) continue;
            if (f.length() < 8L * 1024 * 1024) continue;
            // 名字过关还要真被识别成对话模型：别把出图/音乐/转写的 gguf 混进「更合适的模型」候选
            if (!ModelDetect.canChat(f)) continue;
            out.add(f);
        }
    }

    /** 候选用同一套口径快速打分（不依赖 UI 文案）。 */
    private static int quickScore(int mb, int layers, int ctx, int nativeCtx, String tpl,
                                  boolean mm, boolean coder, long availMb, int kvBytes) {
        if (layers <= 0) return 1;
        int s = 3;
        if (mm) s -= 1;
        if (nativeCtx > 0 && nativeCtx < 8192) s -= 1;
        if (mb < 1500) s -= 1;
        if ("none".equals(tpl)) s -= 1;
        if (coder) s += 1;
        // 权重之外还要算这 8192 上下文的 KV：以前只拿权重和可用内存比，
        // 结果是「权重装得下但一开长上下文就 OOM」的模型也被推荐。
        long kvMb = kvBytes > 0 ? (long) kvBytes * Math.max(1, ctx) / (1024 * 1024) : 0;
        if (mb + kvMb > availMb) s -= 1;
        if (s < 1) s = 1;
        if (s > 5) s = 5;
        return s;
    }

    /** 这份内存给定了权重体积和 KV，最多能开多少上下文（不超过模型原生窗口）。 */
    public static int ctxCap(long availMb, long totalMb, long weightMb, int kvBytes, int nativeCtx) {
        if (kvBytes <= 0) return 0;
        // 模型可能已经加载：只看 availMem 会把权重重复扣一次，于是 16G 机被算成只能开 2K。
        // 内存池取「可用」与「总内存 55%」的较大值，再扣系统预留、权重、计算缓冲。
        long pool = Math.max(availMb, (long) (totalMb * 0.55));
        long free = pool - sysReserve(totalMb) - weightMb - 500;
        if (free <= 0) return 0;
        long byMem = free * 1024 * 1024 / kvBytes;
        int cap = nativeCtx > 0 ? Math.min((int) Math.min(byMem, Integer.MAX_VALUE), nativeCtx) : (int) Math.min(byMem, Integer.MAX_VALUE);
        return Math.max(0, cap);
    }

    /** 给系统/App 自身留的余量：按总内存的 4% 算，400~1200MB 之间，换机器自动变。 */
    public static long sysReserve(long totalMb) {
        long r = totalMb * 4 / 100;
        if (r < 400) r = 400;
        if (r > 1200) r = 1200;
        return r;
    }

    /** 给定内存和 KV，权重最多能有多大（按 8192 上下文 + 系统预留 + 500MB 计算缓冲）。 */
    public static int weightCap(long availMb, long totalMb, int kvBytes, int ctx) {
        long kvMb = kvBytes > 0 ? (long) kvBytes * ctx / (1024 * 1024) : 0;
        return (int) Math.max(0, availMb - sysReserve(totalMb) - 500 - kvMb);
    }
}
