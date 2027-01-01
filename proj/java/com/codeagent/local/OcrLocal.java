package com.codeagent.local;

import android.content.Context;

import java.io.File;

/**
 * 本地文字识别（OCR，独立槽位）。
 *
 * <p>为什么单独做一个槽位，而不是继续用「主模型 + 视觉投影器」看图：</p>
 * <ul>
 *   <li>专用识别模型（PaddleOCR-VL 这一族，gguf 头 {@code arch=paddleocr}）不吃对话模板，
 *       提示词是一个固定前缀，温度必须 0 —— 和对话模型的用法根本不是一回事，
 *       以前只能把它绑到主模型槽，绑上去对话能力就没了；</li>
 *   <li>它自己有配套的投影器（同一个仓库的 {@code *-mmproj.gguf}），
 *       和主模型的视觉投影器不是同一个文件，混挂会直接不工作。</li>
 * </ul>
 *
 * <p>调用契约照官方 README（{@code llama-cli -m … --mmproj … -p 'OCR:' --image x.jpg --temp 0}）：
 * 提示词＝「元素级前缀 + 图片占位符」，不经过对话模板。这里不调 {@code formatChat}，
 * 直接把它拼在 {@link LlmEngine#visionMarker()} 前面送进 {@code nGenerateImg}。</p>
 *
 * <p>内存：OCR 权重按需加载、跑完即卸（和 {@link TransLocal} 一样），
 * 不常驻，不和主模型抢内存；加载期间会临时覆盖 {@link ModelProfile}，
 * 所以跑前存一份、跑完原样还回去，主模型的 KV 预算不受影响。</p>
 */
public final class OcrLocal {

    /** 官方 README 给的六种元素级提示，前缀就是模型训练时用的，别自己改写。 */
    public static final String[] PROMPTS = {
            "OCR:",
            "Formula Recognition:",
            "Table Recognition:",
            "Chart Recognition:",
            "Seal Recognition:",
            "Spotting:"
    };

    /** 与 {@link #PROMPTS} 一一对应的中文名，给界面用。 */
    public static final String[] PROMPT_NAMES = {
            "整页正文",
            "公式",
            "表格",
            "图表",
            "印章",
            "版面定位（Spotting，要更多视觉 token）"
    };

    private static LlmEngine eng;
    private static String loadedPath = "";
    private static String loadedProj = "";
    private static final Object LOCK = new Object();
    private static volatile String lastError = "";

    private OcrLocal() {
    }

    /** 绑定的 OCR 主权重；没绑或文件不在都返回 null。 */
    public static File model(Prefs p) {
        if (p == null) return null;
        String s = p.ocrModel();
        if (s == null || s.length() == 0) return null;
        File f = new File(s);
        return f.isFile() ? f : null;
    }

    /** 绑定的 OCR 投影器；没绑或文件不在都返回 null。 */
    public static File mmproj(Prefs p) {
        if (p == null) return null;
        String s = p.ocrMmproj();
        if (s == null || s.length() == 0) return null;
        File f = new File(s);
        return f.isFile() ? f : null;
    }

    /** 识别能不能用：权重和投影器都真在，且开关没关。 */
    public static boolean available(Prefs p) {
        if (p == null) return false;
        if (!p.b(Prefs.K_OCR_ON, true)) return false;
        return model(p) != null && mmproj(p) != null;
    }

    /** 上一次识别没做成的真实原因。 */
    public static String lastError() {
        return lastError == null ? "" : lastError;
    }

    /**
     * 设置页与能力卡共用的一句话：按真实文件、真实体积、真实开关现算，
     * 不写死「已就绪」；缺哪一半就说缺哪一半。
     */
    public static String status(Prefs p) {
        if (p == null) return "识别不可用（拿不到设置）";
        boolean on = p.b(Prefs.K_OCR_ON, true);
        File m = model(p);
        File j = mmproj(p);
        String rawM = p.str(Prefs.K_OCR_MODEL, "").trim();
        String rawJ = p.str(Prefs.K_OCR_MMPROJ, "").trim();
        StringBuilder sb = new StringBuilder();
        sb.append(on ? "开关：开" : "开关：关（关着不会加载识别权重）").append(" · ");
        if (m != null && j != null) {
            sb.append("权重 ").append(m.getName()).append("（").append(Util.humanSize(m.length())).append("）")
                    .append(" + 投影器 ").append(j.getName()).append("（").append(Util.humanSize(j.length())).append("）")
                    .append(" · 合计 ").append(Util.humanSize(m.length() + j.length()))
                    .append(" · 识别时加载、跑完即释放，不占主模型槽");
            return sb.toString();
        }
        if (m == null && rawM.length() == 0) {
            sb.append("没绑识别权重");
        } else if (m == null) {
            sb.append("绑的权重读不到（").append(rawM).append("）");
        } else {
            sb.append("权重已绑 ").append(m.getName()).append("（").append(Util.humanSize(m.length())).append("）");
        }
        if (j == null && rawJ.length() == 0) {
            sb.append(" · 没绑 OCR 投影器（缺它不能看图，识别跑不起来）");
        } else if (j == null) {
            sb.append(" · 绑的投影器读不到（").append(rawJ).append("）");
        } else {
            sb.append(" · 投影器已绑 ").append(j.getName()).append("（").append(Util.humanSize(j.length())).append("）");
        }
        return sb.toString();
    }

    /**
     * 识别一张图。必须在后台线程调用，方法等到出完或超时才返回。
     *
     * @param imagePath 图片绝对路径（jpg/png/bmp，走 mtmd 的解码器）
     * @param kind      {@link #PROMPTS} 里的下标，越界按 0 处理
     * @return 识别出的文字；空串表示没做成，原因见 {@link #lastError()}
     */
    public static String recognize(Context c, Prefs p, String imagePath, int kind) {
        lastError = "";
        File m = model(p);
        File j = mmproj(p);
        if (m == null) {
            lastError = "没有绑定识别权重（" + Prefs.K_OCR_MODEL + " 为空或文件不在）";
            return "";
        }
        if (j == null) {
            lastError = "没有绑定 OCR 投影器（" + Prefs.K_OCR_MMPROJ + " 为空或文件不在）";
            return "";
        }
        if (imagePath == null || !new File(imagePath).isFile()) {
            lastError = "图片读不到：" + imagePath;
            return "";
        }
        final int k = (kind >= 0 && kind < PROMPTS.length) ? kind : 0;
        // 和翻译共用同一把锁：两者都是「临时加载一份大权重、跑完释放」，
        // 同时进来会互相把内存吃光，也让 ModelProfile 的结构快照互相踩。
        synchronized (TransLocal.LOCK) {
            TransLocal.snapshotSave();
            try {
                return recognize0(c, p, m, j, imagePath, k);
            } finally {
                TransLocal.snapshotRestore();
            }
        }
    }

    private static String recognize0(Context c, Prefs p, File m, File j, String imagePath, int kind) {
        long t0 = System.currentTimeMillis();
        if (eng == null) eng = new LlmEngine();
        if (!LlmEngine.NATIVE_OK) {
            lastError = "原生推理库没加载，识别用不了";
            return "";
        }
        // 权重或投影器任一个换了，都必须重载：句柄里攥着的是上一份文件
        boolean same = eng.isLoaded()
                && m.getAbsolutePath().equals(loadedPath)
                && j.getAbsolutePath().equals(loadedProj);
        if (eng.isLoaded() && !same) {
            eng.unload();
            loadedPath = "";
            loadedProj = "";
            eng = new LlmEngine();
        }
        int threads = 2;
        try {
            DeviceProfile dp = new DeviceProfile(c);
            threads = Math.max(2, Math.min(6, dp.cores / 2));
        } catch (Throwable ignored) {
        }
        int maxTok = 1024;
        try {
            maxTok = Math.max(64, p.i(Prefs.K_OCR_MAXTOK, 1024));
        } catch (Throwable ignored) {
        }
        int ctx = Math.max(4096, maxTok + 2048);
        int vtok = 1024;
        try {
            vtok = Math.max(64, p.i(Prefs.K_OCR_VTOK, 1024));
        } catch (Throwable ignored) {
        }
        if (!eng.isLoaded()) {
            long t1 = System.currentTimeMillis();
            if (!eng.load(m.getAbsolutePath(), ctx, threads)) {
                lastError = "识别权重加载失败：" + eng.getLastError();
                return "";
            }
            loadedPath = m.getAbsolutePath();
            App.append("debug_pipeline.txt", "[识别] 加载 " + m.getName() + " 用了 "
                    + (System.currentTimeMillis() - t1) + "ms（ctx " + ctx + " · " + threads + " 线程）");
        }
        if (loadedProj.length() == 0 || !j.getAbsolutePath().equals(loadedProj)) {
            long t1 = System.currentTimeMillis();
            if (!eng.loadMmproj(j.getAbsolutePath(), threads, vtok)) {
                lastError = "OCR 投影器加载失败：" + eng.getLastError();
                return "";
            }
            loadedProj = j.getAbsolutePath();
            App.append("debug_pipeline.txt", "[识别] 投影器 " + j.getName() + " 加载完，"
                    + eng.visionInfo() + " · " + (System.currentTimeMillis() - t1) + "ms"
                    + " · 视觉 token 上限 " + vtok);
        }
        if (!eng.hasVision()) {
            lastError = "这个投影器没有给出可用的视觉能力：" + eng.visionInfo();
            return "";
        }
        // 官方用法就是「元素级前缀 + 图片占位符」这一个字符串，不加对话模板、不加系统提示。
        // 占位符必须放在前缀前面：引擎照 llama.cpp mtmd-cli 的口径，图在前、指令在后
        // （mtmd-cli.cpp: "most models require the marker before each image" → marker + prompt）。
        // 放到后面能分词成功但模型会瞎编（实测输出成串 "i=000…"），所以顺序不能反。
        String prompt = eng.visionMarker() + PROMPTS[kind];
        String out = "";
        long cap = Math.max(300000L, (long) maxTok * 1000L);
        try {
            long t1 = System.currentTimeMillis();
            // 温度 0：识别要的是可复现的结果，不是创作
            eng.start(prompt, imagePath, maxTok, 0f, 1f, 1, 1f, 0);
            while (eng.isRunning()) {
                String snap = eng.poll();
                if (snap != null && snap.length() > 0) out = snap;
                if (System.currentTimeMillis() - t1 > cap) {
                    eng.cancel();
                    lastError = "识别超时（" + (cap / 1000) + " 秒）：可把视觉 token 调小或换小一点的图";
                    break;
                }
                try {
                    Thread.sleep(80);
                } catch (InterruptedException e) {
                    break;
                }
            }
            String tail = eng.poll();
            if (tail != null && tail.length() > 0) out = tail;
        } catch (Throwable e) {
            lastError = String.valueOf(e.getMessage());
        }
        String r = out == null ? "" : out.trim();
        if (r.length() == 0 && lastError.length() == 0) {
            lastError = eng.getLastError().length() > 0 ? eng.getLastError() : "模型没有输出";
        }
        // 跑完就释放：OCR 权重不该常驻，否则和主模型一起把可用内存吃光
        try {
            if (eng.isLoaded() && !eng.isRunning()) {
                eng.unload();
                loadedPath = "";
                loadedProj = "";
            }
        } catch (Throwable ignored) {
        }
        App.append("debug_pipeline.txt", "[识别] " + m.getName() + " · 提示 " + PROMPTS[kind]
                + " · 图 " + new File(imagePath).getName()
                + " → " + r.length() + " 字符 · " + (System.currentTimeMillis() - t0) + "ms"
                + (lastError.length() > 0 ? " · 错误：" + lastError : ""));
        return r;
    }
}
