package com.codeagent.local;

import android.content.Context;

import java.io.File;
import java.util.ArrayList;
import java.util.List;

/**
 * 本机模型搭配：按这台机器「当前可用内存」挑一套能真跑起来的模型，并说清每个模型管哪件事。
 *
 * 和 ModelCatalog 的区别：
 *   ModelCatalog 是「能下什么」的全量货架；
 *   ModelPlan 是「你这台机器该下什么」的处方 —— 每项都写明走哪条代码链路、
 *   缺了会导致什么功能不可用、体积多少、装在哪。
 *
 * 档位不是按物理内存算的，是按 MemAvailable 算的：一台 16G 手机开着微信抖音，
 * 系统只剩 6G 可用，那它就只能按 6G 档配，硬上 9B 一定会被杀进程。
 * 所有体积都是 2026-12-24 对下载地址做 HEAD 拿到的真实 Content-Length。
 */
public final class ModelPlan {

    public static final String MIRROR = "https://hf-mirror.com/";

    public static final int K_MAIN = 1;        // 主模型（文本，可能带视觉）
    public static final int K_VISION = 2;      // 视觉投影器
    public static final int K_AUDIO = 3;       // 能直接听音频的全能模型
    public static final int K_AUDIO_PROJ = 4;  // 带音频塔的投影器
    public static final int K_ASR = 5;         // whisper ggml
    public static final int K_EMB = 6;         // 向量
    public static final int K_SD = 7;          // 出图
    public static final int K_SUB = 8;         // 子模型
    public static final int K_MUSIC = 9;       // 音乐生成（audio.cpp）

    /** 一份文件：它在整套里扮演什么角色、多大、从哪下、落地叫什么。 */
    public static final class Need {
        public final String role;      // 主模型 / 视觉投影器 / 音频投影器 / 向量 / 转写 / 出图 / 子模型
        public final String file;      // 处方上的标准落地名
        public final String url;
        public final double gb;
        /** 可选件：缺了不影响主链路，只是少一项增强。 */
        public final boolean optional;
        /** 槽位类型：判断「本机有没有等价文件」时按类型放宽，不认死文件名。 */
        public final int kind;

        Need(String role, String file, String url, double gb, boolean optional) {
            this.role = role;
            this.file = file;
            this.url = url;
            this.gb = gb;
            this.optional = optional;
            this.kind = kindOf(file);
        }
    }

    /**
     * 按文件名认槽位。
     * 用途只是「这台机器上已有的文件能不能顶替处方里那个」，认错顶多是把等价文件当可用，
     * 所以宁可保守：只有同族、同用途的命名才放宽，跨家族一律不认。
     */
    private static int kindOf(String file) {
        String n = file.toLowerCase(java.util.Locale.US);
        if (n.startsWith("mmproj") && (n.contains("omni") || n.contains("audio"))) return K_AUDIO_PROJ;
        if (n.startsWith("mmproj")) return K_VISION;
        if (n.contains("omni")) return K_AUDIO;
        if (n.endsWith(".bin")) return K_ASR;
        if (n.contains("bge") || n.contains("embedding") || n.contains("embed")) return K_EMB;
        if (n.contains("stable-diffusion") || n.contains("sdxl") || n.startsWith("sd-")) return K_SD;
        if (n.contains("stable-audio") || n.contains("stable_audio") || n.contains("musicgen")
                || n.contains("acestep") || n.contains("ace-step")
                || n.contains("yue2") || n.contains("music3")
                || n.contains("minimax-music") || n.contains("heartmula")) return K_MUSIC;
        if (n.contains("minicpm") || n.contains("qwen3.5-2b")) return K_SUB;
        return K_MAIN;
    }

    /** 一项能力：靠哪条链路实现、需要哪些文件。 */
    public static final class Capability {
        public final String title;     // 「看懂图片」
        public final String engine;    // 「主模型 + 视觉投影器（mtmd）」
        public final String missing;   // 缺文件时会怎样
        public final Need[] needs;

        Capability(String title, String engine, String missing, Need[] needs) {
            this.title = title;
            this.engine = engine;
            this.missing = missing;
            this.needs = needs;
        }
    }

    /** 一台机器的一整套处方。 */
    public static final class Plan {
        public final String tier;
        public final long availMb;
        public final long totalMb;
        public final Capability[] caps;

        Plan(String tier, long availMb, long totalMb, Capability[] caps) {
            this.tier = tier;
            this.availMb = availMb;
            this.totalMb = totalMb;
            this.caps = caps;
        }
    }

    private ModelPlan() {
    }

    // ---------------------------------------------------------------- 文件清单

    private static Need main(String file, String repo, double gb) {
        return new Need("主模型", file, MIRROR + repo + "/resolve/main/" + file, gb, false);
    }

    private static Need proj(String tag, double gb) {
        return new Need("视觉投影器", "mmproj-" + tag + "-F16.gguf",
                MIRROR + "unsloth/" + tag + "-GGUF/resolve/main/mmproj-F16.gguf", gb, false);
    }

    private static Need omniMain() {
        return new Need("全能模型", "LFM3-Omni-2B-Q4_K_M.gguf",
                MIRROR + "LiquidAI/LFM3-Omni-2B-GGUF/resolve/main/LFM3-Omni-2B-Q4_K_M.gguf", 1.02, false);
    }

    private static Need omniProj() {
        return new Need("音频+视觉投影器", "mmproj-LFM3-Omni-2B-Q8_0.gguf",
                MIRROR + "LiquidAI/LFM3-Omni-2B-GGUF/resolve/main/mmproj-LFM3-Omni-2B-Q8_0.gguf", 0.47, false);
    }

    private static Need embBge() {
        return new Need("向量模型（省空间）", "bge-small-zh-v1.5-q8_0.gguf",
                MIRROR + "CompendiumLabs/bge-small-zh-v1.5-gguf/resolve/main/bge-small-zh-v1.5-q8_0.gguf", 0.02, false);
    }

    private static Need embQwen() {
        return new Need("向量模型", "Qwen3-Embedding-0.6B-Q8_0.gguf",
                MIRROR + "Qwen/Qwen3-Embedding-0.6B-GGUF/resolve/main/Qwen3-Embedding-0.6B-Q8_0.gguf", 0.60, false);
    }

    private static Need asrBig() {
        return new Need("语音转写", "ggml-large-v3-turbo-q5_0.bin",
                MIRROR + "ggerganov/whisper.cpp/resolve/main/ggml-large-v3-turbo-q5_0.bin", 0.53, false);
    }

    private static Need asrSmall() {
        return new Need("语音转写", "ggml-small.bin",
                MIRROR + "ggerganov/whisper.cpp/resolve/main/ggml-small.bin", 0.45, false);
    }

    private static Need sd(boolean q8) {
        String f = q8 ? "stable-diffusion-v1-5-pruned-emaonly-Q8_0.gguf"
                : "stable-diffusion-v1-5-pruned-emaonly-Q4_0.gguf";
        String local = q8 ? "sd-v1-5-pruned-emaonly-Q8_0.gguf" : "sd-v1-5-pruned-emaonly-Q4_0.gguf";
        return new Need("出图模型", local,
                MIRROR + "second-state/stable-diffusion-v1-5-GGUF/resolve/main/" + f, q8 ? 1.64 : 1.46, false);
    }

    private static Need music() {
        return new Need("音乐生成模型", "stable-audio-3-small-music-q8_0.gguf",
                MIRROR + "audio-cpp/audio.cpp-gguf/resolve/main/Stable-Audio-3-Small-Music-GGUF/"
                        + "stable-audio-3-small-music-q8_0.gguf", 1.57, true);
    }

    private static Need subCoder() {
        return new Need("子模型（代码/工具）", "MiniCPM5-2B-Q4_K_M.gguf",
                MIRROR + "openbmb/MiniCPM5-2B-GGUF/resolve/main/MiniCPM5-2B-Q4_K_M.gguf", 1.45, true);
    }

    private static Need subFast() {
        return new Need("子模型（快答）", "Qwen3.5-2B-UD-Q4_K_XL.gguf",
                MIRROR + "unsloth/Qwen3.5-2B-GGUF/resolve/main/Qwen3.5-2B-UD-Q4_K_XL.gguf", 1.25, true);
    }

    // ---------------------------------------------------------------- 处方

    /**
     * 按可用内存出这一套处方。
     * 判据：权重 + 投影器 + KV（按模型真实层结构算）+ 约 300MB 计算缓冲，必须落在可用内存之内。
     */
    public static Plan build(Context ctx) {
        DeviceProfile dp = new DeviceProfile(ctx);
        long avail = dp.availMb > 0 ? dp.availMb : dp.totalMb;

        String tier;
        Need mainModel;
        Need mainProj;
        Need emb;
        Need asr;
        Need sd;
        Need sub;

        if (avail < 3500) {
            tier = "轻量档（可用约 " + fmtGb(avail) + "）";
            mainModel = main("Qwen3.5-2B-UD-Q4_K_XL.gguf", "unsloth/Qwen3.5-2B-GGUF", 1.25);
            mainProj = proj("Qwen3.5-2B", 0.62);
            emb = embBge();
            asr = asrSmall();
            sd = sd(false);
            sub = subFast();
        } else if (avail < 6000) {
            tier = "标准档（可用约 " + fmtGb(avail) + "）";
            mainModel = main("Qwen3.5-4B-UD-Q4_K_XL.gguf", "unsloth/Qwen3.5-4B-GGUF", 2.71);
            mainProj = proj("Qwen3.5-4B", 0.63);
            emb = embBge();
            asr = asrBig();
            sd = sd(true);
            sub = subFast();
        } else if (avail < 9000) {
            // 本机就在这一档：16G 物理内存，实际可用 6～7G
            tier = "旗舰档（可用约 " + fmtGb(avail) + "）";
            mainModel = main("Qwen3.5-4B-UD-Q4_K_XL.gguf", "unsloth/Qwen3.5-4B-GGUF", 2.71);
            mainProj = proj("Qwen3.5-4B", 0.63);
            emb = embQwen();
            asr = asrBig();
            sd = sd(true);
            sub = subCoder();
        } else {
            tier = "大杯（可用约 " + fmtGb(avail) + "）";
            mainModel = main("Qwen3.5-9B-UD-Q4_K_XL.gguf", "unsloth/Qwen3.5-9B-GGUF", 5.56);
            mainProj = proj("Qwen3.5-9B", 0.85);
            emb = embQwen();
            asr = asrBig();
            sd = sd(true);
            sub = subCoder();
        }

        List<Capability> caps = new ArrayList<Capability>();

        caps.add(new Capability("对话 / 写代码 / 改文件",
                "主模型 · llama.cpp 文本推理",
                "没有主模型，对话、写代码、改文件、联网研究全都用不了",
                new Need[]{mainModel}));

        caps.add(new Capability("看懂图片（截图 / 照片 / 图表）",
                "主模型 + 视觉投影器 · mtmd 图像通道",
                "只装主模型不装投影器：能聊天，但发图只会当成一个附件名，读不出画面内容",
                new Need[]{mainModel, mainProj}));

        caps.add(new Capability("听懂音频（直接听，不先转文字）",
                "LFM3-Omni 投影器内含音频塔 · mtmd 音频通道",
                "缺这套：录音只能先转写成文字再读，语气和背景声音里的信息会丢",
                new Need[]{omniMain(), omniProj()}));

        caps.add(new Capability("语音转文字 / 视频音轨转写",
                "whisper.cpp · ggml 格式，与主模型互不干扰",
                "缺它：录音、会议、视频里说的话都进不来，只能手打",
                new Need[]{asr}));

        caps.add(new Capability("看视频（抽帧后按图理解）",
                "主模型 + 视觉投影器，按帧送图，不需要额外模型",
                "投影器缺了，视频只能看到文件名和时长",
                new Need[]{mainModel, mainProj}));

        caps.add(new Capability("读文档（Word / PDF / Excel / PPT）",
                "内置解析器直接抽文字，不需要额外模型",
                "这一项不依赖任何模型文件，装好主模型就能用",
                new Need[]{mainModel}));

        caps.add(new Capability("本地出图",
                "stable-diffusion.cpp · 纯 CPU 后端",
                "缺出图模型：只能改图和裁剪，不能凭空画",
                new Need[]{sd}));

        caps.add(new Capability("记忆检索 / 知识库语义搜索",
                "向量模型 · llama.cpp embedding",
                "缺向量模型：记忆和知识库只能按关键词搜，换个说法就搜不到",
                new Need[]{emb}));

        caps.add(new Capability("本地做音乐（真模型作曲）",
                "audio.cpp · Stable Audio 3 扩散，CPU 出 44.1kHz 立体声",
                "可选件：不装也能出声，但走内置规则合成（乐理+合成器，不是神经网络作曲，风格上限有限）",
                new Need[]{music()}));

        caps.add(new Capability("子模型分工（代码 / 快答）",
                "独立子模型槽，主模型忙时分担",
                "可选件：不装也能用，只是所有活都由主模型一个人干",
                new Need[]{sub}));

        return new Plan(tier, avail, dp.totalMb, caps.toArray(new Capability[0]));
    }

    // ---------------------------------------------------------------- 查文件

    public static final int ST_NONE = 0;      // 没有
    public static final int ST_PARTIAL = 1;   // 有文件，但体积明显不对（断线残包 / 0 字节占位）
    public static final int ST_OK = 2;        // 完整

    /** 应用 models 目录 + 手机 Download/gguf 里有没有这个文件。 */
    public static boolean present(Context ctx, String fileName) {
        return exact(ctx, fileName) != null;
    }

    /** 同名文件（可能有，但体积不一定对）。 */
    public static File exact(Context ctx, String fileName) {
        for (File dir : searchDirs(ctx)) {
            if (dir == null) continue;
            File f = find(dir, fileName, 0);
            if (f != null) return f;
        }
        return null;
    }

    /** 落地文件的真实字节数，没找到返回 -1。 */
    public static long sizeOf(Context ctx, String fileName) {
        File f = exact(ctx, fileName);
        return f == null ? -1 : f.length();
    }

    /** 全部候选目录里的模型文件（递归 4 层，跳过 .part/.tmp/.bak/.json）。同一文件只出现一次。 */
    public static java.util.List<File> scan(Context ctx) {
        java.util.List<File> out = new java.util.ArrayList<File>();
        // 候选目录彼此重叠：Download 根递归下去就包含 Download/gguf，/sdcard 与
        // /storage/emulated/0 又是同一处的两个名字。按真实路径去重，否则「检测到 N 个模型」
        // 会把同一份文件数两遍，列表里也会出现两张一样的卡。
        java.util.HashSet<String> seen = new java.util.HashSet<String>();
        for (File dir : searchDirs(ctx)) {
            if (dir == null) continue;
            java.util.List<File> one = new java.util.ArrayList<File>();
            int[] budget = new int[]{SCAN_BUDGET};
            walk(dir, one, 0, budget);
            if (budget[0] <= 0) {
                // 截断要留痕：不然「只扫到一半」会被当成「本机就这几个模型」。
                try {
                    App.append("debug_models.txt", "[扫描] " + dir.getAbsolutePath()
                            + " 超过 " + SCAN_BUDGET + " 条，已截断，只收前 " + one.size() + " 个模型文件");
                } catch (Throwable ignored) {
                }
            }
            for (File f : one) {
                if (seen.add(realKey(f))) out.add(f);
            }
        }
        return out;
    }

    /** 去重键：真实路径（解析符号链接/别名），拿不到就用绝对路径。 */
    /**
     * 同一个文件的判定键：规范化路径 + 长度，并且统一小写。
     *
     * <p>手机内部存储多数是大小写不敏感的文件系统（实测模拟器上 /sdcard/LLM 与 /sdcard/llm
     * 是同一个目录，canonicalPath 却给出两个不同字符串），只按 canonicalPath 去重会把
     * 同一份模型算两遍——扫描报告里会出现两条一模一样的目录、总数比实际多，
     * 用户看着就像检测乱了。统一小写后同一处只算一次。</p>
     */
    private static String realKey(File f) {
        String p;
        try {
            p = f.getCanonicalPath();
        } catch (Throwable t) {
            p = f.getAbsolutePath();
        }
        if (p == null) p = "";
        return (p + "|" + (f == null ? 0 : f.length())).toLowerCase(java.util.Locale.US);
    }

    /** 目录去重键：只按规范化路径小写，避免 /sdcard 与 /storage/emulated/0 各扫一遍。 */
    private static String dirKey(File d) {
        String p;
        try {
            p = d.getCanonicalPath();
        } catch (Throwable t) {
            p = d.getAbsolutePath();
        }
        if (p == null) p = "";
        return p.toLowerCase(java.util.Locale.US);
    }

    private static void walk(File dir, java.util.List<File> out, int depth) {
        walk(dir, out, depth, null);
    }

    /**
     * 递归收模型文件。
     *
     * @param budget 剩下的条目预算（null = 不限）。扫的是用户自己的下载/文档目录，
     *               里面可能有几万个文件，没有预算的话设置页一开就是几十秒空白。
     */
    private static void walk(File dir, java.util.List<File> out, int depth, int[] budget) {
        if (dir == null || depth > 4) return;
        if (budget != null && budget[0] <= 0) return;
        File[] fs = dir.listFiles();
        if (fs == null) return;
        for (File f : fs) {
            if (f == null) continue;
            if (budget != null) {
                if (budget[0] <= 0) return;
                budget[0]--;
            }
            if (f.isDirectory()) {
                walk(f, out, depth + 1, budget);
                continue;
            }
            String n = f.getName().toLowerCase(java.util.Locale.US);
            if (n.endsWith(".part") || n.endsWith(".tmp") || n.endsWith(".bak")
                    || n.endsWith(".json") || n.endsWith(".log")) continue;
            if (!(n.endsWith(".gguf") || n.endsWith(".bin"))) continue;
            // 4MB 以下的是占位/配置/半截文件，不是模型；不收进来，免得「检测」被这些东西搅乱
            if (f.length() < 4L * 1024 * 1024) continue;
            out.add(f);
        }
    }

    /**
     * 本机拿来顶替这份处方的文件：同名优先；没有就按槽位放宽。
     * 手机里已经有 Qwen3.5-4B 的 Q8 版、任意 mmproj、任意 whisper 时，
     * 不该再让人下一份同功能的东西 —— 那才是白占存储。
     */
    public static File match(Context ctx, Need n) {
        File ex = exact(ctx, n.file);
        if (ex != null) return ex;
        for (File f : scan(ctx)) {
            if (sameSlot(f, n)) return f;
        }
        return null;
    }

    private static boolean sameSlot(File f, Need n) {
        String nm = f.getName().toLowerCase(java.util.Locale.US);
        double gb = f.length() / (1024.0 * 1024.0 * 1024.0);
        int slot = ModelDetect.slotOf(f);
        boolean namedOmni = nm.contains("lfm") || nm.contains("omni");
        switch (n.kind) {
            case K_VISION:
                return slot == ModelDetect.VISION && gb >= 0.10 && gb <= 2.00;
            case K_AUDIO_PROJ:
                return slot == ModelDetect.AUDIO_PROJ && gb >= 0.10 && gb <= 3.00;
            case K_AUDIO:
                // 音频这条线只认自带音频塔的家族（LFM3 / Qwen-Omni），别的对话模型不会听音频
                return namedOmni;
            case K_ASR:
                return slot == ModelDetect.ASR && gb >= 0.05 && gb <= 4.00;
            case K_EMB:
                return slot == ModelDetect.EMB && gb <= 4.00;
            case K_SD:
                return slot == ModelDetect.SD && gb >= 0.30 && gb <= 12.00;
            case K_MUSIC:
                return slot == ModelDetect.MUSIC && gb >= 0.20 && gb <= 8.00;
            case K_SUB:
                return slot == ModelDetect.MAIN && gb >= 0.30 && gb <= 4.00;
            default:
                // 主模型：只要真被识别成对话模型、且不是几十兆的玩具文件，就算「这台机器上能用」。
                // 以前卡死「体积必须落在处方 ±量级」：用户自己拷进来的 2.3B / 1B / 4B-abliterated
                // 一律判成「没有」，界面就一直写缺主模型，明明文件就在手机里。
                return slot == ModelDetect.MAIN && gb >= 0.25;
        }
    }

    /**
     * 三态：没有 / 有但残缺 / 可用。
     * 同名文件按体积判（防断线残包、0 字节占位）；不同名但同槽位算可用。
     */
    public static int stateOf(Context ctx, Need n) {
        File ex = exact(ctx, n.file);
        if (ex != null) {
            double want = n.gb * 1024.0 * 1024.0 * 1024.0;
            return ex.length() >= want * 0.55 ? ST_OK : ST_PARTIAL;
        }
        return match(ctx, n) != null ? ST_OK : ST_NONE;
    }

    /**
     * 本机拿哪份文件顶上，给界面显示用；没有返回空串。
     * 2026-12-31：说清「这个文件被识别成了什么」，否则用户看到自己拷进来的文件被当成别的角色，
     * 只会更糊涂（"明明有这个文件，为什么说缺"）。
     */
    public static String note(Context ctx, Need n) {
        File ex = exact(ctx, n.file);
        if (ex != null) {
            return "本机 " + ex.getName() + " " + Util.humanSize(ex.length());
        }
        File alt = match(ctx, n);
        if (alt != null) {
            ModelDetect.Info di = ModelDetect.identify(alt);
            String tag = " · 识别为" + di.label;
            // 以前这里一律写「本机已有 X」，别的家族的模型被当成同款顶上时，
            // 看上去就像这份处方本身已经在手机里了 —— 说清是顶替，别让人误判。
            String tail = "（不是同一款，功能相近，可先用）";
            if (sameFamily(alt.getName(), n.file)) {
                return "本机同族文件 " + alt.getName() + " " + Util.humanSize(alt.length()) + "，顶上" + tag;
            }
            return "本机用 " + alt.getName() + " " + Util.humanSize(alt.length()) + tail + tag;
        }
        return "";
    }

    /** 取文件名里第一段当家族名：Qwen3.5-4B.Q8_0.gguf 与 Qwen3.5-4B-UD-Q4_K_XL.gguf 同为 qwen3。 */
    private static String familyOf(String name) {
        if (name == null) return "";
        String s = name.toLowerCase(java.util.Locale.US);
        int cut = s.length();
        for (String sp : new String[]{"-", ".", "_"}) {
            int i = s.indexOf(sp);
            if (i > 0 && i < cut) cut = i;
        }
        return s.substring(0, cut);
    }

    /** 同一家族（同系列模型的不同量化/尺寸）才算「已有同款」；MiniCPM 顶 Qwen 不算。 */
    private static boolean sameFamily(String a, String b) {
        String fa = familyOf(a);
        String fb = familyOf(b);
        return fa.length() >= 3 && fa.equals(fb);
    }

    private static File find(File dir, String name, int depth) {
        if (dir == null || depth > 6) return null;
        File direct = new File(dir, name);
        if (direct.isFile()) return direct;
        File[] fs = dir.listFiles();
        if (fs == null) return null;
        for (File f : fs) {
            if (f.isDirectory()) {
                File hit = find(f, name, depth + 1);
                if (hit != null) return hit;
            }
        }
        return null;
    }

    /**
     * 全部要扫的目录：App 自己的模型目录 + 手机上下载/文档里那些「用户自己塞进来的模型」常驻的地方。
     *
     * <p>2026-12-31：以前只扫 Download/gguf 与私有 models。用户把 gguf 直接丢在 Download 根、
     * Documents、或 SD 卡 models 目录时，界面上一直写「缺主模型 / 待下载」，其实文件就在手机上——
     * 模型检测只认自己下载清单里的东西，这是最典型的「检查不出来」。</p>
     */
    public static File[] searchDirs(Context ctx) {
        java.util.LinkedHashMap<String, File> m = new java.util.LinkedHashMap<String, File>();
        for (File d : ModelDir.all(ctx)) addDir(m, d);
        try {
            File ext = android.os.Environment.getExternalStorageDirectory();
            if (ext != null) {
                addDir(m, new File(ext, "Download"));
                addDir(m, new File(new File(ext, "Download"), "AI码匠"));
                addDir(m, new File(ext, "Documents"));
                addDir(m, new File(ext, "models"));
                // 用户自己建的「放模型」目录，常见叫法直接纳进来：
                // 从电脑拖进根目录建个 LLM / gguf / 模型 文件夹是最常见的一步，
                // 以前这些位置一个都不扫，文件明明在手机上却一直写「缺主模型」。
                for (String nm : USER_DIR_NAMES) addDir(m, new File(ext, nm));
            }
            if (ctx != null) {
                File ef = ctx.getExternalFilesDir(null);
                if (ef != null) addDir(m, new File(ef, "models"));
                addDir(m, new File(ctx.getFilesDir(), "models"));
                // 用户自己在设置里登记的额外目录（Download 之外的位置，不想搬文件就用这个）
                try {
                    for (String p : new Prefs(ctx).scanDirs()) addDir(m, new File(p));
                } catch (Throwable ignored) {
                }
            }
        } catch (Throwable ignored) {
        }
        if (m.isEmpty() && ctx != null) {
            File d = ModelDir.dir(ctx);
            addDir(m, d);
        }
        return m.values().toArray(new File[0]);
    }

    private static void addDir(java.util.Map<String, File> m, File d) {
        if (d == null || !d.isDirectory()) return;
        // 键用规范化路径的小写：/sdcard/LLM 与 /sdcard/llm 是同一处，别当两个目录各扫一遍。
        // 已存在就不覆盖：保留第一次加进来的那个名字（用户建的是 LLM，报告里就该写 LLM）。
        String k = dirKey(d);
        if (!m.containsKey(k)) m.put(k, d);
    }

    /** 手机上用户自己新建的「放模型」文件夹，常见叫法。只加真存在的。 */
    private static final String[] USER_DIR_NAMES = {
            "LLM", "llm", "gguf", "GGUF", "Models", "models_gguf", "HuggingFace", "huggingface",
            "模型", "AI模型", "AI码匠", "MyModels", "Downloads"
    };

    /** 一个目录的扫描实况：给界面写「为什么这里的模型没被认出来」，而不是一句写死的话。 */
    public static final class DirStat {
        public String path;
        /** exists / missing / denied / ok */
        public String state;
        public int models;
        /** 递归被预算截断时置 true。 */
        public boolean truncated;
    }

    /**
     * 每个候选目录的真实扫描结果。
     *
     * <p>用户说「我自己下载的模型检测不到」时，必须能一句话说清卡在哪一步：
     * 目录不存在 / 目录在但这台机器没给「所有文件访问权限」（listFiles 直接返回 null）/
     * 读到了几个模型。以前界面只报总数，读不到和没有在界面上长得一模一样。</p>
     */
    public static java.util.List<DirStat> report(Context ctx) {
        java.util.List<DirStat> out = new java.util.ArrayList<DirStat>();
        // 关键：Android 11+ 没有「所有文件访问权限」时，公共目录的 listFiles() 不一定返回 null，
        // 而是**返回空数组**——看着就像「这个目录里真的没有模型」。实测把权限 deny 掉以后
        // Download 显示「读到 0 个」，跟目录为空完全一样，用户只能以为检测坏了。
        // 所以公共存储下的目录必须先查权限，没权限直接标「读不到」。
        boolean canPublic = true;
        try {
            canPublic = ModelDir.canUseDl(ctx);
        } catch (Throwable ignored) {
        }
        for (File dir : searchDirs(ctx)) {
            if (dir == null) continue;
            DirStat st = new DirStat();
            st.path = dir.getAbsolutePath();
            boolean onPublic = st.path != null && (st.path.startsWith("/storage/emulated")
                    || st.path.startsWith("/sdcard"));
            if (onPublic && !canPublic) {
                st.state = "denied";
                out.add(st);
                continue;
            }
            if (!dir.exists()) {
                st.state = "missing";
                out.add(st);
                continue;
            }
            File[] fs = dir.listFiles();
            if (fs == null) {
                st.state = "denied";
                out.add(st);
                continue;
            }
            java.util.List<File> one = new java.util.ArrayList<File>();
            int[] budget = new int[]{SCAN_BUDGET};
            walk(dir, one, 0, budget);
            st.state = "ok";
            st.models = one.size();
            st.truncated = budget[0] <= 0;
            out.add(st);
        }
        return out;
    }

    /** 单个目录最多看多少个条目：目录异常大时不要把设置页拖死。 */
    private static final int SCAN_BUDGET = 20000;

    public static String fmtGb(long mb) {
        return String.format(java.util.Locale.US, "%.1fG", mb / 1024.0);
    }
}
