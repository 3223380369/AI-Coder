package com.codeagent.local;

import java.io.File;
import java.util.Locale;

/**
 * 模型识别：判断「这个文件本身是什么」，而不是「它是不是我们下载清单里的那个文件名」。
 *
 * <p>为什么要有它：以前模型检测等于对照 {@link ModelPlan} 的处方文件名 —— 只有 App 自己下过、
 * 名字一字不差的文件才被认成「已就绪」。用户从电脑、网盘、U 盘自己拷进来的
 * {@code Aion-1.0-Instruct-2.3B-Q4_K_M.gguf}、{@code K2-Horizon-1B-Q8_0.gguf}、
 * {@code Spark-X2.6-4B-abliterated-Q6_K.gguf} 这类文件，名字对不上就一直显示「缺主模型 / 待下载」，
 * 明明已经在手机上却检查不出来。</p>
 *
 * <p>现在按三条独立证据判：① 文件名里的用途关键词（发布者的意图声明）；
 * ② gguf 头的事实（arch / pooling_type / chat_template，物理上改不了）；
 * ③ 体积量级（排除残包与占位文件）。头里的证据优先于文件名，文件名优先于猜测。</p>
 */
public final class ModelDetect {

    /** 槽位：文件该去干什么。 */
    public static final int MAIN = 0;        // 对话 / 写代码
    public static final int VISION = 1;      // 视觉投影器 mmproj
    public static final int AUDIO_PROJ = 2;  // 音频投影器 mmproj
    public static final int ASR = 3;         // whisper 转写
    public static final int EMB = 4;         // 向量 / 重排
    public static final int SD = 5;          // 出图扩散
    public static final int MUSIC = 6;       // 音乐生成
    /**
     * 专用 OCR 识别模型（PaddleOCR-VL 这一族：arch=paddleocr，没有对话模板，
     * 提示词是固定前缀 {@code OCR:}，温度 0）。
     * 以前这类权重只能落进 MAIN，绑上去就把对话能力换成识别能力；现在它有自己的槽。
     */
    public static final int OCR = 7;
    /** OCR 专用投影器（同一个仓库的 *-mmproj.gguf，不能和主模型的视觉投影器混用）。 */
    public static final int OCR_PROJ = 8;

    public static final String[] LABEL = {
            "对话模型", "视觉投影器", "音频投影器", "语音转写", "向量模型", "出图模型", "音乐模型",
            "识别模型（OCR）", "OCR 投影器"
    };

    /** 识别结果：槽位 + 中文名 + 判定依据（给界面写人话用）。 */
    public static final class Info {
        public final int slot;
        public final String label;
        public final String why;
        /** 能不能当对话主模型。 */
        public final boolean chat;
        /** 头里读到的对话模板名（没有就 none）。 */
        public final String template;
        /** 头里读到的架构名（没读到就空串）。 */
        public final String arch;

        Info(int slot, String why, String template, String arch) {
            this.slot = slot;
            this.label = LABEL[slot];
            this.why = why == null ? "" : why;
            this.chat = slot == MAIN;
            this.template = template == null ? "none" : template;
            this.arch = arch == null ? "" : arch;
        }

        /** 一行话：「对话模型（带 qwen3 对话模板）」。 */
        public String text() {
            return label + (why.length() > 0 ? "（" + why + "）" : "");
        }
    }

    private ModelDetect() {
    }

    /**
     * 识别结果缓存：键是「路径 + 体积 + 修改时间」，文件一换自动失效。
     * 读 gguf 头是顺序 I/O，一个 3GB 的模型读一次就要几十毫秒；能力卡上好几种能力都要问同一个文件，
     * 不缓存就会把同一份头读十几遍（实测首屏因此卡到几十秒，卡片一直不出来）。
     */
    private static final java.util.HashMap<String, Info> CACHE = new java.util.HashMap<String, Info>();

    /** 按文件名 + gguf 头 + 体积判角色。任何来源的文件都走这一条（结果带缓存）。 */
    public static Info identify(File f) {
        if (f == null || !f.isFile()) return new Info(MAIN, "文件不存在", "none", "");
        String key = f.getAbsolutePath() + "|" + f.length() + "|" + f.lastModified();
        synchronized (CACHE) {
            Info hit = CACHE.get(key);
            if (hit != null) return hit;
        }
        Info r = identify0(f);
        synchronized (CACHE) {
            if (CACHE.size() > 400) CACHE.clear();
            CACHE.put(key, r);
        }
        return r;
    }

    private static Info identify0(File f) {
        if (f == null || !f.isFile()) return new Info(MAIN, "文件不存在", "none", "");
        String n = f.getName().toLowerCase(Locale.US);
        long mb = f.length() / (1024L * 1024L);

        // ---- ① 文件名：发布者写的用途 ----
        int byName = -1;
        String whyName = "";
        if (n.contains("mmproj")) {
            if (looksOcr(n)) {
                // OCR 的投影器和主模型的视觉投影器长得一样（都叫 mmproj-*.gguf、arch 都是 clip 系），
                // 靠文件名里的族名分开：PaddleOCR 的投影器挂到主模型上是不工作的。
                byName = OCR_PROJ;
                whyName = "名字带 mmproj + OCR 族名，是 OCR 专用投影器";
            } else if (n.contains("omni") || n.contains("audio")) {
                byName = AUDIO_PROJ;
                whyName = "名字带 mmproj + audio/omni，是音频投影器";
            } else {
                byName = VISION;
                whyName = "名字带 mmproj，是视觉投影器";
            }
        } else if (looksOcr(n)) {
            byName = OCR;
            whyName = "名字是专用 OCR 识别模型（PaddleOCR-VL / DotsOCR / LightOnOCR 一族）";
        } else if (has(n, "stable-audio", "stable_audio", "musicgen", "ace-step", "acestep", "yue2",
                "music3", "minimax-music", "minimax_music", "heartmula") || n.startsWith("music-")) {
            byName = MUSIC;
            whyName = "名字是音乐生成模型";
        } else if (has(n, "stable-diffusion", "sdxl", "flux", "z-image", "zimage", "vae")
                || n.startsWith("sd-")) {
            byName = SD;
            whyName = "名字是出图扩散模型";
        } else if (n.contains("whisper") || (n.contains("ggml-") && n.contains("turbo"))) {
            byName = ASR;
            whyName = "名字是 whisper 转写模型";
        } else if (has(n, "bge-", "bge_", "gte-", "gte_", "m3e", "text2vec", "nomic", "mxbai", "jina",
                "embed", "rerank", "bce-", "e5-", "e5_")) {
            byName = EMB;
            whyName = "名字是向量/嵌入模型";
        } else if (n.endsWith(".bin")) {
            // GGML 老格式的 .bin 基本都是声学/转写类；对话模型不会有这种后缀
            byName = ASR;
            whyName = "GGML .bin 格式，属转写/声学模型";
        }

        // ---- ② gguf 头：物理事实（轻量读，只取 arch / pooling / 有没有对话模板）----
        Head hd = null;
        if (n.endsWith(".gguf") && mb >= 8) hd = head(f);
        String arch = hd != null ? hd.arch : "";
        String tpl = hd != null && hd.template ? "有" : "none";
        int byHead = -1;
        String whyHead = "";
        if (hd != null && hd.read) {
            String a = arch.toLowerCase(Locale.US);
            if (a.contains("paddleocr") || a.contains("dotsocr") || a.contains("dots_ocr")
                    || a.contains("deepseek2ocr") || a.contains("lightonocr")) {
                // 这条比文件名硬：OCR 权重的 arch 就叫 paddleocr，改不了名。
                // 用户把它重命名成 xxx-q4.gguf 也一样认得出来。
                byHead = OCR;
                whyHead = "gguf 头 arch=" + arch + "（专用 OCR 识别模型）";
            } else if (a.contains("whisper")) {
                byHead = ASR;
                whyHead = "gguf 头 arch=" + arch + "（转写模型）";
            } else if (a.contains("clip") || a.contains("siglip")) {
                byHead = VISION;
                whyHead = "gguf 头 arch=" + arch + "（视觉塔/投影器）";
            } else if (a.contains("diffusion") || a.startsWith("sd") || a.contains("flux")) {
                byHead = SD;
                whyHead = "gguf 头 arch=" + arch + "（出图扩散）";
            } else if (a.contains("audiogen") || a.contains("music") || a.contains("ace")) {
                byHead = MUSIC;
                whyHead = "gguf 头 arch=" + arch + "（音频生成）";
            }
            // 模型自己声明了池化方式 = 它就是个向量模型，这条比名字硬
            if (byHead < 0 && hd.pooling >= 0) {
                byHead = EMB;
                whyHead = "gguf 头声明了池化方式 pooling_type=" + hd.pooling + "（向量模型）";
            }
        }

        // ---- ③ 合成结论：头 > 名字 > 默认 ----
        if (byHead >= 0) {
            // mmproj / OCR 投影器这一类别名很明确，头判成别的也不会是对话模型，按名字纠正
            if (byName == VISION || byName == AUDIO_PROJ || byName == OCR_PROJ) {
                return new Info(byName, whyName, tpl, arch);
            }
            return new Info(byHead, whyHead, tpl, arch);
        }
        if (byName >= 0) return new Info(byName, whyName, tpl, arch);

        // 剩下的是候选对话模型：有模板就直说，没模板也要标出来（加载会退化成纯文本拼接）
        if (hd != null && hd.read && !hd.template) {
            return new Info(MAIN, "名字没标用途，gguf 头里也没有对话模板（可能不是对话模型）", tpl, arch);
        }
        if (hd != null && hd.read) {
            return new Info(MAIN, "gguf 头里带对话模板，可当对话模型", tpl, arch);
        }
        return new Info(MAIN, "没读到 gguf 头（体积小于 8MB 或文件不完整）", tpl, arch);
    }

    /** 只要角色判定，不要细节。 */
    public static int slotOf(File f) {
        return identify(f).slot;
    }

    /** 这个文件能不能设成对话主模型（投影器/转写/出图/音乐/向量都不行）。 */
    public static boolean canChat(File f) {
        return identify(f).chat;
    }

    /**
     * 文件名里有没有 OCR 族名：PaddleOCR-VL / PaddleOCR / PP-OCR / DotsOCR / LightOnOCR / DeepSeek-OCR。
     * 只看名字，不碰文件；给槽位绑定和「本机有哪些文件能当识别模型」两处共用一份词表。
     */
    static boolean looksOcr(String n) {
        if (n == null) return false;
        String s = n.toLowerCase(Locale.US);
        return s.contains("paddleocr") || s.contains("paddle-ocr") || s.contains("paddle_ocr")
                || s.contains("ppocr") || s.contains("pp-ocr")
                || s.contains("dots.ocr") || s.contains("dots-ocr") || s.contains("dots_ocr")
                || s.contains("dotsocr")
                || s.contains("lighton") || s.contains("deepseek2ocr") || s.contains("deepseek-ocr");
    }

    /** 这个槽位属不属于 OCR 系（识别模型本体或它的投影器）。 */
    public static boolean isOcrSlot(int slot) {
        return slot == OCR || slot == OCR_PROJ;
    }

    /**
     * gguf 头里只跟「用途」有关的三件事：架构名、池化方式、有没有对话模板。
     *
     * <p>为什么要单独做一份轻量读：{@link GgufMeta#read} 要读出整套 KV 供内存/KV 预算用，
     * 在模拟器上单个文件要 1.8–3.0 秒（实测日志 {@code [gguf] … 头解析 3003ms}），
     * 能力卡要问好几个槽位，首屏直接卡到几十秒、卡片一直不出来。
     * 这里用 64KB 缓冲流顺序解析，词表那种十几万条字符串的数组只跳字节，几十毫秒就完。</p>
     */
    static final class Head {
        String arch = "";
        int pooling = -1;
        boolean template = false;
        /** 是否真读到 KV 段（文件不完整/不是 gguf 时为 false）。 */
        boolean read = false;
    }

    private static final java.util.HashMap<String, Head> HEADS = new java.util.HashMap<String, Head>();

    static Head head(File f) {
        if (f == null || !f.isFile()) return new Head();
        String key = f.getAbsolutePath() + "|" + f.length() + "|" + f.lastModified();
        synchronized (HEADS) {
            Head h = HEADS.get(key);
            if (h != null) return h;
        }
        Head h = head0(f);
        synchronized (HEADS) {
            if (HEADS.size() > 400) HEADS.clear();
            HEADS.put(key, h);
        }
        return h;
    }

    private static Head head0(File f) {
        Head h = new Head();
        java.io.DataInputStream in = null;
        try {
            in = new java.io.DataInputStream(
                    new java.io.BufferedInputStream(new java.io.FileInputStream(f), 1 << 16));
            byte[] magic = new byte[4];
            in.readFully(magic);
            if (magic[0] != 'G' || magic[1] != 'G' || magic[2] != 'U' || magic[3] != 'F') return h;
            long ver = u32(in);
            if (ver < 2) return h;
            // 走到这里就是真的 gguf 头，后面哪个数字不对劲也不影响「这是模型文件」这个结论
            h.read = true;
            u64(in);                             // tensor 数，用不上
            long kv = u64(in);                   // KV 数
            if (kv <= 0 || kv > 2000000L) return h;
            // GGUF 值类型 → 定长字节数（8=string、9=array 特殊处理）
            int[] fixed = {1, 1, 2, 2, 4, 4, 4, 1, 0, 0, 8, 8, 8};
            for (long i = 0; i < kv; i++) {
                String k = str(in);
                int t = (int) u32(in);
                if ("general.architecture".equals(k)) {
                    if (t == 8) h.arch = str(in);
                    else skipVal(in, t, fixed);
                } else if (k.endsWith("pooling_type")) {
                    if (isNum(t)) h.pooling = (int) num(in, t);
                    else skipVal(in, t, fixed);
                } else if ("tokenizer.chat_template".equals(k)) {
                    if (t == 8) {
                        String s = str(in);
                        h.template = s != null && s.length() > 0;
                    } else {
                        skipVal(in, t, fixed);
                    }
                } else {
                    skipVal(in, t, fixed);
                }
            }
        } catch (Throwable ignored) {
            // 头读一半出错也保留已拿到的证据（arch 之类），够判定用途了
        } finally {
            try {
                if (in != null) in.close();
            } catch (Throwable ignored) {
            }
        }
        return h;
    }

    private static boolean isNum(int t) {
        return t == 0 || t == 1 || t == 2 || t == 3 || t == 4 || t == 5;
    }

    private static long num(java.io.DataInputStream in, int t) throws java.io.IOException {
        switch (t) {
            case 0: return in.readUnsignedByte();
            case 1: return in.readByte();
            case 2: return (in.readUnsignedByte()) | (in.readUnsignedByte() << 8);
            case 3: return in.readShort();
            case 4: return u32(in);
            case 5: return in.readInt();
            case 10:
            case 11: return in.readLong();
            default: return -1;
        }
    }

    private static void skipVal(java.io.DataInputStream in, int t, int[] fixed) throws java.io.IOException {
        if (t == 8) {
            long n = u64(in);
            skipBytes(in, n);
        } else if (t == 9) {
            int et = (int) u32(in);
            long n = u64(in);
            if (et == 8) {
                // 词表那种十几万条字符串：只读长度再跳字节，一条都不分配 String
                for (long i = 0; i < n; i++) skipBytes(in, u64(in));
            } else if (et >= 0 && et < fixed.length) {
                skipBytes(in, (long) fixed[et] * n);
            } else {
                throw new java.io.IOException("bad array elem type " + et);
            }
        } else if (t >= 0 && t < fixed.length) {
            skipBytes(in, fixed[t]);
        } else {
            throw new java.io.IOException("bad kv type " + t);
        }
    }

    private static void skipBytes(java.io.DataInputStream in, long n) throws java.io.IOException {
        if (n < 0 || n > 512L * 1024 * 1024) throw new java.io.IOException("bad skip " + n);
        while (n > 0) {
            long s = in.skip(n);
            if (s <= 0) {
                in.readByte();               // 缓冲区到边界时 skip 可能返回 0
                s = 1;
            }
            n -= s;
        }
    }

    private static long u32(java.io.DataInputStream in) throws java.io.IOException {
        return ((long) in.readUnsignedByte()) | ((long) in.readUnsignedByte() << 8)
                | ((long) in.readUnsignedByte() << 16) | ((long) in.readUnsignedByte() << 24);
    }

    /** GGUF 是全程小端：u64 必须逐字节拼，用 DataInputStream.readLong 读出来是反的。 */
    private static long u64(java.io.DataInputStream in) throws java.io.IOException {
        long v = 0;
        for (int i = 0; i < 8; i++) v |= ((long) in.readUnsignedByte()) << (8 * i);
        return v;
    }

    private static String str(java.io.DataInputStream in) throws java.io.IOException {
        long n = u64(in);
        if (n < 0 || n > 32L * 1024 * 1024) throw new java.io.IOException("bad string len " + n);
        byte[] b = new byte[(int) n];
        in.readFully(b);
        return new String(b, "UTF-8");
    }

    private static boolean has(String n, String... keys) {
        for (String k : keys) if (n.contains(k)) return true;
        return false;
    }
}
