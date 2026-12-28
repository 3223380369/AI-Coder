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
        if (n.contains("stable-audio") || n.contains("musicgen")) return K_MUSIC;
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

    /** 两处目录里全部模型文件（递归 6 层，跳过 .part/.tmp/.bak/.json）。 */
    public static java.util.List<File> scan(Context ctx) {
        java.util.List<File> out = new java.util.ArrayList<File>();
        for (File dir : searchDirs(ctx)) {
            if (dir != null) walk(dir, out, 0);
        }
        return out;
    }

    private static void walk(File dir, java.util.List<File> out, int depth) {
        if (dir == null || depth > 6) return;
        File[] fs = dir.listFiles();
        if (fs == null) return;
        for (File f : fs) {
            if (f == null) continue;
            if (f.isDirectory()) {
                walk(f, out, depth + 1);
                continue;
            }
            String n = f.getName().toLowerCase(java.util.Locale.US);
            if (n.endsWith(".part") || n.endsWith(".tmp") || n.endsWith(".bak")
                    || n.endsWith(".json") || n.endsWith(".log")) continue;
            if (n.endsWith(".gguf") || n.endsWith(".bin")) out.add(f);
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
        if (kindOf(nm) != n.kind) return false;
        switch (n.kind) {
            case K_VISION:
                return gb >= 0.30 && gb <= 1.60;
            case K_AUDIO:
                // 项目里音频本来就走两套：LFM3 系自带音频塔；Qwen2.5-Omni 配套（名字带 omni）。
                // 这里以前只认 lfm，把 Omni 那套判成永远缺件 —— 跟 Prefs.audioMmprojAuto()
                // （注释就写着「Omni 的 mmproj」）和 Agent 的「图音同轮」提示自相矛盾，等于把
                // 项目自己支持的路线写窄了。现在两套都认。
                return (nm.contains("lfm") || nm.contains("omni")) && gb >= 0.50 && gb <= 3.00;
            case K_AUDIO_PROJ:
                return (nm.contains("lfm") || nm.contains("omni")) && gb >= 0.20 && gb <= 3.00;
            case K_ASR:
                return gb >= 0.10 && gb <= 4.00;
            case K_EMB:
                return gb <= 1.50;
            case K_SD:
                return gb >= 0.60 && gb <= 8.00;
            case K_SUB:
                return gb >= 0.40 && gb <= 3.50;
            default:
                // 主模型：要和处方标称体积同量级，免得把 0.5G 的小模型当成 4B 顶上
                return gb >= n.gb * 0.6 && gb <= n.gb * 2.2;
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

    /** 本机拿哪份文件顶上，给界面显示用；没有返回空串。 */
    public static String note(Context ctx, Need n) {
        File ex = exact(ctx, n.file);
        if (ex != null) {
            return "本机 " + ex.getName() + " " + Util.humanSize(ex.length());
        }
        File alt = match(ctx, n);
        if (alt != null) {
            // 以前这里一律写「本机已有 X」，别的家族的模型被当成同款顶上时，
            // 看上去就像这份处方本身已经在手机里了 —— 说清是顶替，别让人误判。
            String tail = "（不是同一款，功能相近，可先用）";
            if (sameFamily(alt.getName(), n.file)) {
                return "本机同族文件 " + alt.getName() + " " + Util.humanSize(alt.length()) + "，顶上";
            }
            return "本机用 " + alt.getName() + " " + Util.humanSize(alt.length()) + tail;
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

    /** 应用自己的 models 目录，外加手机 Download/gguf（手动塞进来的模型通常在这）。 */
    public static File[] searchDirs(Context ctx) {
        java.util.List<File> ds = ModelDir.all(ctx);
        if (ds.isEmpty()) ds.add(ModelDir.dir(ctx));
        return ds.toArray(new File[0]);
    }

    public static String fmtGb(long mb) {
        return String.format(java.util.Locale.US, "%.1fG", mb / 1024.0);
    }
}
