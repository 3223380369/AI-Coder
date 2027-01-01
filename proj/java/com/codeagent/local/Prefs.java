package com.codeagent.local;

import android.content.Context;
import android.content.SharedPreferences;

/** 设置项集中管理。 */
public class Prefs {

    public static final String K_MODE = "mode";
    public static final String K_MODEL_PATH = "model_path";
    public static final String K_CTX = "n_ctx";
    /**
     * 没设置过上下文长度时的兜底值。
     * 以前主循环按 16384、设置页按 4096，两边不一致：用户看到的数字不是真正在跑的。
     * 统一到这里一处，谁要改默认值只改这一行。
     */
    public static final int DEF_CTX = 8192;
    public static final String K_THREADS = "threads";
    public static final String K_TEMP = "temp";
    public static final String K_TOPP = "top_p";
    public static final String K_REPEAT = "repeat";
    /** 采样种子：>0 固定（同问题同材料可复现），0 每次随机。 */
    public static final String K_SEED = "seed";
    public static final String K_MAXTOK = "max_tokens";
    public static final String K_BASE = "remote_base";
    public static final String K_KEY = "remote_key";
    public static final String K_RMODEL = "remote_model";
    public static final String K_ENGINE = "engine";
    public static final String K_RESULTS = "max_results";
    public static final String K_STEPS = "max_steps";
    /** 「允许 AI 动文件」这一个开关在两页（图片与音乐 / 网页与联网）都有复选框，文案必须一模一样，
     * 否则用户会以为这是两个不同的开关，实际写的是同一个键（allow_write）。 */
    public static final String TXT_ALLOW_WRITE = "允许 AI 动文件（写 / 改 / 移动 / 删除；出图、生成音乐也算写盘）";

    public static final String K_ALLOW_WRITE = "allow_write";
    public static final String K_NO_THINK = "no_think";
    public static final String K_EXTRA = "sys_extra";

    private final SharedPreferences sp;
    private final Context ctx;

    public Prefs(Context c) {
        sp = c.getSharedPreferences("codeagent", Context.MODE_PRIVATE);
        ctx = c.getApplicationContext();
    }

    /**
     * 模型目录搬家后，把所有以旧目录开头的路径改成新目录。
     * 不改的话主模型/投影器/子模型那些绝对路径全部失效，界面上会显示「模型不存在」。
     */
    public int remapPaths(java.io.File from, java.io.File to) {
        if (from == null || to == null) return 0;
        String fp = from.getAbsolutePath();
        String tp = to.getAbsolutePath();
        if (fp.equals(tp)) return 0;
        String fpSlash = fp.endsWith("/") ? fp : fp + "/";
        String tpSlash = tp.endsWith("/") ? tp : tp + "/";
        SharedPreferences.Editor e = sp.edit();
        int n = 0;
        for (java.util.Map.Entry<String, ?> en : sp.getAll().entrySet()) {
            Object v = en.getValue();
            if (!(v instanceof String)) continue;
            String s = (String) v;
            if (!s.startsWith(fpSlash)) continue;
            e.putString(en.getKey(), tpSlash + s.substring(fpSlash.length()));
            n++;
        }
        if (n > 0) e.apply();
        return n;
    }

    public String str(String k, String def) {        // 同一个键历史上有被写成 boolean/int 的情况（比如开关用 setB 存），
        // 直接 getString 会抛 ClassCastException 把 App 打死，这里统一兜住再转字符串。
        Object v = sp.getAll().get(k);
        return v == null ? def : String.valueOf(v);
    }

    public void setStr(String k, String v) {
        sp.edit().putString(k, v).apply();
    }

    public int i(String k, int def) {
        Object o = sp.getAll().get(k);
        if (o == null) return def;
        if (o instanceof Integer) return ((Integer) o).intValue();
        String v = String.valueOf(o);
        try {
            return Integer.parseInt(v.trim());
        } catch (Throwable t) {
            return def;
        }
    }

    public float f(String k, float def) {
        Object o = sp.getAll().get(k);
        if (o == null) return def;
        if (o instanceof Float) return ((Float) o).floatValue();
        String v = String.valueOf(o);
        try {
            return Float.parseFloat(v.trim());
        } catch (Throwable t) {
            return def;
        }
    }

    public boolean b(String k, boolean def) {
        try {
            return sp.getBoolean(k, def);
        } catch (Throwable t) {
            // 同一个键在历史版本里可能存过别的类型（早期有把开关存成字符串的写法），
            // 直接 getBoolean 会抛 ClassCastException，把一个旧键变成整页设置打不开。
            try {
                Object o = sp.getAll().get(k);
                if (o instanceof String) return Boolean.parseBoolean(String.valueOf(o));
                if (o instanceof Number) return ((Number) o).intValue() != 0;
            } catch (Throwable ignored) {
            }
            return def;
        }
    }

    public void setB(String k, boolean v) {
        sp.edit().putBoolean(k, v).apply();
    }

    public void setI(String k, int v) {
        sp.edit().putString(k, String.valueOf(v)).apply();
    }

    public void setF(String k, float v) {
        sp.edit().putString(k, String.valueOf(v)).apply();
    }

    public boolean isLocal() {
        return "local".equals(str(K_MODE, "local"));
    }

    public String modelPath() {
        return str(K_MODEL_PATH, "");
    }

    public String engineName() {
        String e = str(K_ENGINE, "bing");
        // 老版本把 360 设成过默认引擎；360 现在对程序请求一律回验证码页，
        // 老用户升上来如果还留着这个值，联网检索会一路空转，这里直接改回必应。
        if (e == null || e.length() == 0 || "so360".equals(e)) return "bing";
        return e;
    }

    public int maxResults() {
        return i(K_RESULTS, 5);
    }

    public int maxSteps() {
        return i(K_STEPS, 6);
    }

    public boolean allowWrite() {
        return b(K_ALLOW_WRITE, true);
    }

    /** Qwen3 这类带思考模式的模型：默认关思考，手机上省时间省 token。 */
    public boolean noThink() {
        return b(K_NO_THINK, true);
    }

    // ------------------------------------------------ 检索策略（用户可改）
    public static final String K_RESEARCH_ROUNDS = "rs_rounds";     // 最多几轮检索
    public static final String K_EV_BUDGET = "rs_budget";           // 证据包字符预算
    public static final String K_EV_SEGS = "rs_segs";               // 证据段数上限
    public static final String K_DRILL = "rs_drill";                // 摘要不够时下钻几条正文
    public static final String K_FIRSTPARTY = "rs_first";           // 优先限定一手站点
    public static final String K_SEARCH_TIMEOUT = "rs_timeout";     // 单次搜索超时毫秒
    public static final String K_RESEARCH_PAR = "rs_par";           // 检索并发路数（0 = 按 CPU 自动）
    public static final String K_RESEARCH_FAN = "rs_fan";           // 每个查询的额外引擎趟数（0~3）
    public static final String K_AUTO_TUNE = "auto_tune";           // 按内存自动匹配参数
    public static final String K_PURIFY = "purify";                 // 网页净化（去广告）
    public static final String K_PURIFY_STRICT = "purify_strict";   // 严格模式
    public static final String K_GEN_TIMEOUT = "gen_timeout";       // 单次生成超时（0=自动）
    public static final String K_RUN_TIMEOUT = "run_timeout";       // 跑代码超时（0=自动）
    public static final String K_TOOL_CAP = "tool_cap";             // 工具结果回灌上限（0=自动）
    public static final String K_PAGE_CHARS = "page_chars";         // 单页正文上限（0=自动）
    public static final String K_EV_SEG = "rv_seg";                 // 单段证据上限（0=不切）
    public static final String K_EV_TOTAL = "rv_ev_total";          // 单次研究证据总量（0=不限）
    public static final String K_RS_WAIT = "rv_search_wait";        // 单条检索等待毫秒（0=跟随搜索超时）
    public static final String K_PAGE_CACHE_MIN = "page_cache_min";  // 网页缓存分钟数（0=不缓存，每次重抓）
    public static final String K_AGENT_REUSE_MIN = "agent_reuse_min";// 同问题答案复用分钟（0=不复用）
    public static final String K_DEEP_PAGES = "deep_pages";         // 搜索后深读页数（0=自动）
    public static final String K_AD_RULES = "ad_rules";             // 广告规则条数（-1=自动，0=关）
    /** 代理（科学上网）：形如 127.0.0.1:7890，空 = 不用代理。Clash/v2rayN 的本地 HTTP 口就是这种。 */
    public static final String K_PROXY = "proxy";
    /** 视觉投影器（mmproj）路径：和主模型配套的那个 gguf，图片能力全靠它。 */
    public static final String K_MMPROJ = "mmproj_path";
    /** 图片理解总开关：关掉时附件按钮只收文本文件，模型也不会被塞图。 */
    public static final String K_VISION = "vision_on";
    /** 本地附件总开关：关掉后 📎 不再把本机文件内容送进模型（隐私场景用）。 */
    public static final String K_ALLOW_ATTACH = "allow_attach";

    public boolean allowAttach() {
        Object v = sp.getAll().get(K_ALLOW_ATTACH);
        if (v == null) return true;
        if (v instanceof Boolean) return ((Boolean) v).booleanValue();
        String s = String.valueOf(v).trim();
        return "1".equals(s) || "true".equalsIgnoreCase(s);
    }

    public boolean visionOn() {
        Object v = sp.getAll().get(K_VISION);
        if (v == null) return true;
        if (v instanceof Boolean) return ((Boolean) v).booleanValue();
        String s = String.valueOf(v).trim();
        return "1".equals(s) || "true".equalsIgnoreCase(s);
    }

    public String mmprojPath() {
        return str(K_MMPROJ, "");
    }

    /**
     * 一张图最多编多少视觉 token（0 = 用模型自带默认值）。
     *
     * <p>这是「看图慢」的直接旋钮：mtmd 的视觉 token 数和图面积成正比，
     * 默认值下 1080p 截图在 4 线程 CPU 上要编几分钟；限到 384 后能压到 1/3 左右，
     * 描述界面、照片、图表内容依然够用。设置页「图片理解（本地视觉）」里可改。
     */
    public static final String K_VISION_TOKENS = "vision_max_tokens";

    public int visionTokens() {
        return Math.max(0, i(K_VISION_TOKENS, 384));
    }

    public boolean purify() {
        return b(K_PURIFY, true);
    }

    public boolean purifyStrict() {
        return b(K_PURIFY_STRICT, true);
    }

    // 只保底、不封顶：用户填多大就跑多大（这几个值只影响耗时与材料多少，不会把进程撑崩）。
    // 以前这里各有一道上限，界面却写"不设天花板"，填大了被悄悄改小——现在两头一致。
    public int researchRounds() {
        return Math.max(1, i(K_RESEARCH_ROUNDS, 3));
    }

    public int evidenceBudget() {
        int v = Math.max(500, i(K_EV_BUDGET, 4200));
        // 证据是拼进提示词里送的，窗口装不下就是白抓：抓了 16000 字，上下文只有 8192，
        // 结果整段被截成残片，连用户那句问题都被挤出 prompt（这就是联网一问就卡住、答非所问的根）。
        // 这里给它一个按当前上下文算出来的物理上限——不是砍性能，是超过窗口的部分真的装不进去。
        // 想装更多证据，就把上下文调大（设置 → 模型与推理）。
        int ctx = Math.max(1024, i(K_CTX, DEF_CTX));
        int maxTok = Math.max(64, i(K_MAXTOK, 2048));
        int room = Math.max(1200, ctx - maxTok - 2600);
        int fit = Math.max(600, (int) (room * 0.7));
        return Math.min(v, fit);
    }

    public int evidenceSegments() {
        return Math.max(1, i(K_EV_SEGS, 6));
    }

    public int drillPages() {
        return Math.max(0, i(K_DRILL, 1));
    }

    public boolean firstPartyFirst() {
        return b(K_FIRSTPARTY, true);
    }

    /**
     * 来源口径：preferPrimary = 一手优先（正规来源够两条就不收社区转述站），
     * any = 不限来源（一条不剔）。默认跟电脑端一致，走一手优先。
     */
    public static final String K_SRC_MODE = "rs_src_mode";

    public String sourceMode() {
        String v = str(K_SRC_MODE, "preferPrimary");
        return "any".equals(v) ? "any" : "preferPrimary";
    }

    public void setSourceMode(String v) {
        setStr(K_SRC_MODE, "any".equals(v) ? "any" : "preferPrimary");
    }

    /**
     * 检索并发路数：0 表示按 CPU 自动（核数的一半，最少 2、最多 6）。
     * 以前这里是写死的 6，机器强弱一个样——弱机被并发拖死，强机白等着。
     */
    public int researchPar() {
        int v = i(K_RESEARCH_PAR, 0);
        if (v > 0) return v;
        return Math.max(2, Math.min(6, Runtime.getRuntime().availableProcessors() / 2 + 1));
    }

    /**
     * 每个查询额外开几趟引擎：0 = 只用主引擎；1 = 加第二页；2 = 再加 RSS；
     * 3 = 再加 DDG。默认 3，和以前的固定行为一致，但现在用户能自己往下调。
     */
    public int researchFanout() {
        int v = i(K_RESEARCH_FAN, 3);
        return Math.max(0, Math.min(3, v));
    }

    public int searchTimeout() {
        return Math.max(1000, i(K_SEARCH_TIMEOUT, 22000));
    }

    public boolean autoTune() {
        return b(K_AUTO_TUNE, true);
    }

    /** 0 = 按机器自动推导（见 Tuning）。 */
    public int genTimeoutMs() {
        return i(K_GEN_TIMEOUT, 0);
    }

    public int runTimeoutMs() {
        return i(K_RUN_TIMEOUT, 0);
    }

    public int toolCap() {
        return i(K_TOOL_CAP, 0);
    }

    public int pageChars() {
        return i(K_PAGE_CHARS, 0);
    }

    /** 单段证据字符上限（0 = 不切，交给上下文自己撑）。以前写死 2000。 */
    public int evidenceSegChars() {
        return Math.max(0, i(K_EV_SEG, 2000));
    }

    /** 一次研究交给模型的证据总量上限（0 = 不限）。以前写死 24000。 */
    public int evidenceTotalChars() {
        return Math.max(0, i(K_EV_TOTAL, 24000));
    }

    /** 深度研究里「单条检索式」的等待上限（0 = 跟随搜索超时 + 5 秒）。以前写死 25 秒。 */
    public int researchSearchWaitMs() {
        return Math.max(0, i(K_RS_WAIT, 0));
    }

    public int deepPages() {
        return i(K_DEEP_PAGES, 0);
    }

    /** -1 = 自动（按内存决定规则条数），0 = 关闭规则层。 */
    public int adRules() {
        return i(K_AD_RULES, -1);
    }

    /** 本机能力推荐值，换到 32G 内存的机器上会自动给出更大的预算。 */
    public void applyAutoTune(DeviceProfile p) {
        setI(K_CTX, p.ctx);
        setI(K_THREADS, p.threads);
        setI(K_EV_BUDGET, p.evidenceBudget);
        setI(K_EV_SEGS, p.evidenceSegments);
        setI(K_MAXTOK, p.maxTokens);
        setI(K_DRILL, p.drillPages);
        setI(K_RESEARCH_ROUNDS, p.rounds);
        // 子智能体上下文只抬不压：低于 4K 会把子任务的材料截成半套。
        setI("sub_ctx", Math.max(i("sub_ctx", 4096), 4096));
    }

    // ------------------------------------------------ 音频（语音转写 / 朗读 / 原生音频理解）
    /** whisper ggml 模型路径（ggml-small-q5_1.bin 之类）。 */
    public static final String K_ASR_MODEL = "asr_model_path";
    /** 语音功能总开关：关掉后 🎤 按钮不出现，音频文件也不再转写。 */
    public static final String K_ASR_ON = "asr_on";
    /** 识别语言：auto / zh / en / ja …（空或 auto = 自动判断）。 */
    public static final String K_ASR_LANG = "asr_lang";
    /** 朗读回复开关。 */
    public static final String K_TTS_ON = "tts_on";
    /** 朗读语速 0.5–2.0。 */
    public static final String K_TTS_RATE = "tts_rate";
    /** 工具开关：网页渲染（RENDER）与语音合成成文件（SAY），默认开。 */
    public static final String K_TOOL_RENDER = "tool_render_on";
    public static final String K_TOOL_SAY = "tool_say_on";
    /** 允许 AI 动文件（写、改、移动、删、生成图片/语音文件）。关掉后这类指令一律拒绝执行。 */
    public static final String K_TOOL_WRITE = "tool_write_on";
    /** 音频直接喂给模型（需要带音频编码器的 mmproj，如 Qwen2.5-Omni）。 */
    public static final String K_AUDIO_NATIVE = "audio_native";
    /** 音频投影器路径（和 K_MMPROJ 分开，音频/视觉可以是同一个文件也可以是不同的）。 */
    public static final String K_AUDIO_MMPROJ = "audio_mmproj_path";
    /** 向量模型路径：留空就按文件名自动挑最小的，指定了就只用它。 */
    public static final String K_EMBED_MODEL = "embed_model_path";
    /** 免按键语音对话：点一次麦克风就进入连续对话，说完自动断句、自动发问、听完自动再听。 */
    public static final String K_VOICE_HANDSFREE = "voice_handsfree_on";
    /** 停口多久算「说完了」，毫秒。 */
    public static final String K_VOICE_SILENCE_MS = "voice_silence_ms";
    /** 噪音门限档位 1–10（1 最灵敏，容易把小声当人声；10 最稳，嘈杂环境用）。 */
    public static final String K_VOICE_LEVEL = "voice_level";
    /** 朗读最多念多少字（0 = 不截断）。长答案念到一半就该停，不然一直占着麦克风。 */
    public static final String K_TTS_MAX_CHARS = "tts_max_chars";
    /** 本机实测的最大成功加载需求（MB）与当时的一行说明：给「内存账本」当校准参照。 */
    public static final String K_MEM_CALIB_MB = "mem_calib_mb";
    public static final String K_MEM_CALIB_NOTE = "mem_calib_note";
    /** 工具开关：本地音乐生成（MUSIC）与「手机下指令、电脑出视频」（VIDEO），默认开。 */
    public static final String K_TOOL_MUSIC = "tool_music_on";
    public static final String K_TOOL_VIDEO = "tool_video_on";
    /** 电脑端地址与令牌：手机要把视频生成派给电脑时用，例如 http://192.168.1.20:11434。 */
    public static final String K_PC_URL = "pc_url";
    public static final String K_PC_TOKEN = "pc_token";
    /** 本地音乐生成的固定种子：-1 = 按描述自动（同描述同秒数得到同一首）。 */
    public static final String K_MUSIC_SEED = "music_seed";

    // ------------------------------------------------ 文字识别（OCR，独立槽位）
    /**
     * OCR 主权重路径（PaddleOCR-VL 这一族，gguf 头 arch=paddleocr）。
     * 留空 = 不启用识别槽位，走原来的「主模型 + 视觉投影器」看图链路。
     *
     * <p>为什么要单独一个槽位：OCR 权重是「专用识别模型」，它和对话模型的用法不一样——
     * 不吃对话模板、提示词是一个固定前缀（{@code OCR:}），温度必须是 0。
     * 以前这类权重只能当「对话模型」被绑到主模型槽，一加载就抢掉对话能力，
     * 用户要在「能聊天」和「能识字」之间二选一。现在它有自己的位置，两者可以并存。</p>
     */
    public static final String K_OCR_MODEL = "ocr_model_path";
    /** OCR 投影器路径（同一个仓库里的 *-mmproj.gguf，必须和上面那份成对，不能拿别的 mmproj 顶）。 */
    public static final String K_OCR_MMPROJ = "ocr_mmproj_path";
    /** 识别功能开关：关掉后识别按钮不出现、也不加载 OCR 权重。 */
    public static final String K_OCR_ON = "ocr_on";
    /** 单张图最多出多少 token：表格/公式比正文长，给得太小会被截在半句上。 */
    public static final String K_OCR_MAXTOK = "ocr_max_tokens";
    /** OCR 一张图最多编多少视觉 token：越小越快、越容易在手机 CPU 上跑完（默认 1024）。 */
    public static final String K_OCR_VTOK = "ocr_vision_tokens";

    /** OCR 权重：绑定且文件真在才返回路径，否则空串。 */
    public String ocrModel() {
        return validFile(K_OCR_MODEL);
    }

    /** OCR 投影器：同样只认真实存在的文件。 */
    public String ocrMmproj() {
        return validFile(K_OCR_MMPROJ);
    }

    /** 路径型配置的通用校验：非空、去空白、文件真在。 */
    private String validFile(String key) {
        String p = str(key, "");
        if (p == null) return "";
        p = p.trim();
        if (p.length() == 0) return "";
        return new java.io.File(p).isFile() ? p : "";
    }

    /**
     * 翻译专用模型路径：留空 = 翻译借用主模型（省内存、不用再装一份）。
     * 填了就只在「输入框点译」这条链路上用它，和主模型互不顶替 ——
     * 翻译用的小模型（0.5B~1B）比主模型轻，来回译不会挤掉对话。
     */
    public static final String K_TRANSLATE_MODEL = "translate_model_path";

    /**
     * 额外的模型扫描目录（分号分隔的绝对路径）。
     * 用户把 gguf 放在 Download 之外的某个自建文件夹时，靠这个把位置告诉扫描器，
     * 不用再把几个 G 的文件搬来搬去。
     */
    public static final String K_SCAN_DIRS = "models_scan_dirs";

    /** 翻译模型：绑定且文件真在才返回路径，否则空串（调用方据此回退主模型）。 */
    public String translateModel() {
        String p = str(K_TRANSLATE_MODEL, "");
        if (p == null) return "";
        p = p.trim();
        if (p.length() == 0) return "";
        return new java.io.File(p).isFile() ? p : "";
    }

    /** 用户自建的额外扫描目录（去掉空项与不存在的）。 */
    public java.util.List<String> scanDirs() {
        java.util.List<String> out = new java.util.ArrayList<String>();
        String s = str(K_SCAN_DIRS, "");
        if (s == null) return out;
        for (String one : s.split(";")) {
            if (one == null) continue;
            String p = one.trim();
            if (p.length() == 0) continue;
            if (!new java.io.File(p).isDirectory()) continue;
            if (!out.contains(p)) out.add(p);
        }
        return out;
    }

    public boolean voiceHandsFree() {
        return b(K_VOICE_HANDSFREE, false);
    }

    /** 静音判定毫秒：只保底，不封顶（想等多久就等多久）。 */
    public int voiceSilenceMs() {
        return Math.max(300, i(K_VOICE_SILENCE_MS, 1200));
    }

    /** 噪音门限档位：1 最灵敏（约 0.006），10 最稳（约 0.051）。嘈杂环境往大调。 */
    public int voiceLevel() {
        int lv = i(K_VOICE_LEVEL, 3);
        if (lv < 1) lv = 1;
        if (lv > 10) lv = 10;
        return lv;
    }

    /** 真正的判定门限（0–1 的均方根比）。 */
    public float voiceThreshold() {
        return 0.006f + (voiceLevel() - 1) * 0.005f;
    }

    // ------------------------------------------------ 全双工（朗读时也能插话）
    /** 朗读期间一直听，开口就打断朗读。默认开；老机型回声消除差可以关掉。 */
    public static final String K_DUPLEX = "duplex_on";
    /** 连续命中多久才认「真在说话」，毫秒。太短会被咳嗽、桌子响触发。 */
    public static final String K_DUPLEX_MS = "duplex_trigger_ms";
    /** 比底噪高多少倍才算「突然开口」（放大十倍存整数，22 = 2.2 倍）。 */
    public static final String K_DUPLEX_BURST = "duplex_burst_x10";

    public boolean duplexOn() {
        Object v = sp.getAll().get(K_DUPLEX);
        if (v == null) return true;
        if (v instanceof Boolean) return ((Boolean) v).booleanValue();
        String s = String.valueOf(v).trim();
        return "1".equals(s) || "true".equalsIgnoreCase(s);
    }

    public int duplexTriggerMs() {
        return Math.max(120, i(K_DUPLEX_MS, 350));
    }

    public float duplexBurst() {
        int v = i(K_DUPLEX_BURST, 22);
        if (v < 12) v = 12;
        if (v > 60) v = 60;
        return v / 10f;
    }

    // ------------------------------------------------ 记忆（三层里的后两层）
    /** 记忆总开关：关掉后不再自动记，也不往提示里塞。 */
    public static final String K_MEM_ON = "mem_on";
    /** 每轮最多带几条记忆进提示。 */
    public static final String K_MEM_TOP = "mem_top";
    /** 长期记忆条数上限（0 = 不限）。到了上限会先淘汰最久没用、权重最低的。 */
    public static final String K_MEM_LONG_CAP = "mem_long_cap";
    /** 短期草稿保留天数（0 = 不过期）。 */
    public static final String K_MEM_SHORT_DAYS = "mem_short_days";

    // ===== 以下键原先在业务代码里以字符串字面量直接出现，改个名就静默失效、静态也查不到 ----------
    // 统一集中到这里：业务代码只引用常量，键名只有这一个出处。
    public static final String K_DEDUP_MIN = "dedup_min";
    public static final String K_FS_SCAN_CAP = "fs_scan_cap";
    public static final String K_HTTP_LAN = "http_lan";
    public static final String K_HTTP_ON = "http_on";
    public static final String K_HTTP_PORT = "http_port";
    public static final String K_HTTP_TOKEN = "http_token";
    public static final String K_IDLE_MIN = "idle_min";
    public static final String K_IDLE_UNLOAD = "idle_unload";
    public static final String K_IMAGE_API_BASE = "image_api_base";
    public static final String K_IMAGE_API_KEY = "image_api_key";
    public static final String K_IMAGE_ENGINE = "image_engine";
    public static final String K_IMAGE_GEN_ON = "image_gen_on";
    public static final String K_IMAGE_H = "image_h";
    public static final String K_IMAGE_LOCAL_CLIP_G = "image_local_clip_g";
    public static final String K_IMAGE_LOCAL_CLIP_L = "image_local_clip_l";
    public static final String K_IMAGE_LOCAL_DIFFUSION = "image_local_diffusion";
    public static final String K_IMAGE_LOCAL_LLM = "image_local_llm";
    public static final String K_IMAGE_LOCAL_LORA_DIR = "image_local_lora_dir";
    public static final String K_IMAGE_LOCAL_MODEL = "image_local_model";
    public static final String K_IMAGE_LOCAL_NEGATIVE = "image_local_negative";
    public static final String K_IMAGE_LOCAL_SAMPLER = "image_local_sampler";
    public static final String K_IMAGE_LOCAL_SEED = "image_local_seed";
    public static final String K_IMAGE_LOCAL_STEPS = "image_local_steps";
    public static final String K_IMAGE_LOCAL_T5XXL = "image_local_t5xxl";
    public static final String K_IMAGE_LOCAL_THREADS = "image_local_threads";
    public static final String K_IMAGE_LOCAL_TIMEOUT = "image_local_timeout";
    public static final String K_IMAGE_LOCAL_VAE = "image_local_vae";
    public static final String K_IMAGE_W = "image_w";
    public static final String K_KB_DEPTH = "kb_depth";
    public static final String K_KB_ON = "kb_on";
    public static final String K_KB_TOP = "kb_top";
    public static final String K_MEM_SHORT_CAP = "mem_short_cap";
    public static final String K_MUSIC_LOCAL_BACKEND = "music_local_backend";
    public static final String K_MUSIC_LOCAL_MODEL = "music_local_model";
    public static final String K_MUSIC_LOCAL_STEPS = "music_local_steps";
    public static final String K_MUSIC_LOCAL_THREADS = "music_local_threads";
    public static final String K_MUSIC_LOCAL_TIMEOUT = "music_local_timeout";
    public static final String K_MUSIC_WAIT_MIN = "music_wait_min";
    public static final String K_ROOTFS_FILES_MAX = "rootfs_files_max";
    public static final String K_ROOTFS_TOTAL_MB = "rootfs_total_mb";
    public static final String K_RS_CACHE_MIN = "rs_cache_min";
    public static final String K_RS_CALLS = "rs_calls";
    public static final String K_SB_BASE_URL = "sb_base_url";
    public static final String K_SB_ROOT = "sb_root";
    public static final String K_SEARX_BASE = "searx_base";
    public static final String K_SHORT_ANSWER_MIN = "short_answer_min";
    public static final String K_STAT_DEPTH = "stat_depth";
    public static final String K_SUB_ANSWER_CHARS = "sub_answer_chars";
    public static final String K_SUB_CODER_PATH = "sub_coder_path";
    public static final String K_SUB_CTX = "sub_ctx";
    public static final String K_SUB_MAX_TOKENS = "sub_max_tokens";
    public static final String K_SUB_PLANNER_PATH = "sub_planner_path";
    public static final String K_SUB_READER_PATH = "sub_reader_path";
    public static final String K_SUB_VISION_MMPROJ_PATH = "sub_vision_mmproj_path";
    public static final String K_SUB_VISION_PATH = "sub_vision_path";
    public static final String K_SUBAGENT_ON = "subagent_on";
    public static final String K_TUNED_ONCE = "tuned_once";
    public static final String K_VID_FRAMES = "vid_frames";
    public static final String K_VIDEO_H = "video_h";
    public static final String K_VIDEO_W = "video_w";
    public static final String K_VIDEO_WAIT_MIN = "video_wait_min";
    public static final String K_WEB_MIXED_CONTENT = "web_mixed_content";
    public static final String K_WEB_THIRD_PARTY_COOKIE = "web_third_party_cookie";

    /** 子模型路径键：sub_<role>_path。角色是运行时拼的，不能做成常量，只能收成一个函数。 */
    public static String subKey(String role) { return "sub_" + role + "_path"; }

    /** 朗读字数上限：0 表示不截断。 */
    public int ttsMaxChars() {
        return Math.max(0, i(K_TTS_MAX_CHARS, 1200));
    }


    public String asrModel() {
        return str(K_ASR_MODEL, "");
    }

    /**
     * 视觉投影器路径（没选/文件坏了会自己在 models 目录里认一遍，认到就写回）。
     *
     * 这里必须按「当前主模型」配对：目录里可能同时存着 2B/4B/9B/Gemma 好几套 mmproj，
     * 旧逻辑挑体积最大的那个，一旦主模型是 2B 却挂上 9B 的投影器，加载必然失败。
     */
    public String mmprojPathAuto() {
        String p = str(K_MMPROJ, "");
        if (p.length() > 0 && Gguf.isGguf(new java.io.File(p)) && fitsModel(p, modelPath())) return p;
        String found = "";
        for (java.io.File d : ModelDir.all(ctx)) {
            found = scanMmproj(d, false, modelPath());
            if (found.length() > 0) break;
        }
        if (found.length() > 0) {
            setStr(K_MMPROJ, found);
            return found;
        }
        return "";
    }

    /**
     * 投影器和主模型是不是同一族同一规模。
     *
     * <p>2026-12-30 实测校准（模拟器，Qwen3.5-2B 主模型）：
     * 同族不同规模 = 真挂不上（`mmproj-Qwen3.5-4B-F16` 对着 2B 主模型，mtmd 直接报架构不匹配），
     * 所以「族名一致但规模不同」继续判为不配套，不浪费一次 600MB 加载。
     *
     * <p>但名字里根本没写族名/规模的（unsloth 官方那批就叫 `mmproj-F16.gguf`）不能一棍子打死——
     * 旧逻辑 `!n.contains(fam)` 会把它们全部排除，于是「模型配齐了却怎么也挂不上视觉」。
     * 现在这类「信息不足」的投影器放行，让 mtmd 自己判；真挂不上时 ensureProjector 会把
     * prefs 里这条清掉并在对话里报出原因，不会一直白试同一个坏文件。
     */
    public static boolean fitsModel(String mmprojPath, String modelPath) {
        if (mmprojPath == null || mmprojPath.length() == 0) return false;
        if (modelPath == null || modelPath.length() == 0) return true;
        String fam = modelFamily(modelPath);
        String scale = modelScale(modelPath);
        if (fam.length() == 0 && scale.length() == 0) return true;
        String n = new java.io.File(mmprojPath).getName().toLowerCase(java.util.Locale.US);
        String mf = modelFamily(n);
        // 名字里写了族名且和主模型不是一族 → 明确不配套
        if (fam.length() > 0 && mf.length() > 0 && !mf.equals(fam)) return false;
        String ms = modelScale(n);
        // 两边都写了规模且不同 → 明确不配套（实测挂不上）
        if (scale.length() > 0 && ms.length() > 0 && !ms.equals(scale)) return false;
        return true;
    }

    /** 音频投影器（Omni 的 mmproj）：同样只认真 GGUF，名字里要带 omni 才当音频投影器。 */
    public String audioMmprojAuto() {
        String p = audioMmproj();
        if (p != null && p.length() > 0 && Gguf.isGguf(new java.io.File(p))) return p;
        String found = "";
        for (java.io.File d : ModelDir.all(ctx)) {
            found = scanMmproj(d, true);
            if (found.length() > 0) break;
        }
        if (found.length() > 0) {
            setStr(K_AUDIO_MMPROJ, found);
            return found;
        }
        return "";
    }

    /**
     * 在目录里找投影器：名字必须带 mmproj（这是 llama.cpp/mtmd 的通用命名），
     * 且文件头必须是真 GGUF —— 光看后缀会被改名的 APK 骗过去。
     * omni=true 只要 Omni 那套（名字带 omni），false 要视觉那套（名字不带 omni）。
     */
    public static String scanMmproj(java.io.File dir, boolean omni) {
        return scanMmproj(dir, omni, "");
    }

    /** 模型规模标记，如 qwen3.5-9b -> "9b"、gemma-4-e4b -> "4b"。取文件名里最后一个 "<数字>b"。 */
    private static final java.util.regex.Pattern SCALE_PAT =
            java.util.regex.Pattern.compile("(?<![0-9.])([0-9]+(?:\\.[0-9]+)?)b(?![a-z0-9])");

    public static String modelScale(String pathOrName) {
        if (pathOrName == null || pathOrName.length() == 0) return "";
        String n = new java.io.File(pathOrName).getName().toLowerCase(java.util.Locale.US);
        java.util.regex.Matcher m = SCALE_PAT.matcher(n);
        String last = "";
        while (m.find()) last = m.group(1);
        return last;
    }

    /** 模型家族标记，用来防止「Qwen 的 4B」和「Gemma 的 E4B」被当成配套。 */
    public static String modelFamily(String pathOrName) {
        if (pathOrName == null || pathOrName.length() == 0) return "";
        String n = new java.io.File(pathOrName).getName().toLowerCase(java.util.Locale.US);
        String[] fams = {"qwen", "gemma", "llama", "phi", "glm", "minicpm", "internvl", "smol", "mistral", "lfm"};
        for (String f : fams) if (n.contains(f)) return f;
        return "";
    }

    /**
     * 按主模型配对投影器：族名必须一致；名字里带了规模标记的，规模也必须一致。
     * 以前规模不符只是少加 5 分，同一族里如果没有正配的，就会把别的规模的投影器挂上去，
     * 结果是「能挂上但看图一塌糊涂」。现在规模明确不符直接排除，宁可明确报「没配套投影器」。
     */
    public static String scanMmproj(java.io.File dir, boolean omni, String modelPath) {
        if (dir == null) return "";
        java.io.File[] fs = dir.listFiles();
        if (fs == null) return "";
        String fam = modelFamily(modelPath);
        String scale = modelScale(modelPath);
        String best = "";
        int bestScore = -1;
        long bestSize = 0;
        for (java.io.File f : fs) {
            String n = f.getName().toLowerCase(java.util.Locale.US);
            if (!n.contains("mmproj")) continue;
            if (n.contains("omni") != omni) continue;
            if (f.length() < 30L * 1024 * 1024) continue;
            if (!Gguf.isGguf(f)) continue;
            int score = 0;
            if (fam.length() > 0) {
                String mf = modelFamily(n);
                if (mf.length() > 0) {
                    if (!mf.equals(fam)) continue;
                    score += 10;
                } else {
                    // 名字里没写族名（官方 mmproj-F16.gguf 就是这种）→ 可试，只是排在后面
                    score += 2;
                }
            }
            String ms = modelScale(n);
            if (scale.length() > 0 && ms.length() > 0) {
                if (!ms.equals(scale)) continue;
                score += 5;
            } else if (scale.length() > 0) {
                score += 1;
            }
            if (score > bestScore || (score == bestScore && f.length() > bestSize)) {
                bestScore = score;
                bestSize = f.length();
                best = f.getAbsolutePath();
            }
        }
        return best;
    }

    /**
     * 真正可用的 whisper 模型路径：手动选的优先（文件得还在），
     * 否则在 models 目录里自己认一遍（ggml-*.bin，够大），找到就写回设置。
     * 这样下载完模型不用再去文件管理器手点一次，自检/录音两条路都用同一套解析。
     */
    public String asrModelAuto() {
        String p = asrModel();
        if (p != null && p.length() > 0 && new java.io.File(p).isFile()) return p;
        String found = "";
        for (java.io.File d : ModelDir.all(ctx)) {
            found = scanWhisper(d);
            if (found.length() > 0) break;
        }
        if (found.length() > 0) {
            setStr(K_ASR_MODEL, found);
            return found;
        }
        return "";
    }

    /** 在给定目录里挑 whisper 模型：只认 ggml-*.bin，按 small→medium→base→tiny 优先级。 */
    public static String scanWhisper(java.io.File dir) {
        if (dir == null) return "";
        java.io.File[] fs = dir.listFiles();
        if (fs == null) return "";
        String best = "";
        int bestRank = -1;
        for (java.io.File f : fs) {
            String n = f.getName().toLowerCase(java.util.Locale.US);
            if (!n.endsWith(".bin") || !n.startsWith("ggml-")) continue;
            if (f.length() < 20L * 1024 * 1024) continue;
            int rank = n.contains("small") ? 3 : n.contains("medium") ? 4 : n.contains("base") ? 2 : 1;
            if (rank > bestRank) {
                bestRank = rank;
                best = f.getAbsolutePath();
            }
        }
        return best;
    }

    /** 自动执行兜底时，是否允许覆盖已存在的同名文件（默认 false：另存为 auto_xxx）。 */
    public boolean autoRunOverwrite() {
        Object v = sp.getAll().get("auto_run_overwrite");
        if (v == null) return false;
        if (v instanceof Boolean) return ((Boolean) v).booleanValue();
        String s = String.valueOf(v).trim();
        return s.equals("1") || s.equalsIgnoreCase("true");
    }

    public boolean asrOn() {
        Object v = sp.getAll().get(K_ASR_ON);
        if (v == null) return true;
        if (v instanceof Boolean) return ((Boolean) v).booleanValue();
        String s = String.valueOf(v).trim();
        return "1".equals(s) || "true".equalsIgnoreCase(s);
    }

    public String asrLang() {
        String s = str(K_ASR_LANG, "auto");
        return s.trim().length() == 0 ? "auto" : s.trim();
    }

    public boolean ttsOn() {
        Object v = sp.getAll().get(K_TTS_ON);
        if (v == null) return false;
        if (v instanceof Boolean) return ((Boolean) v).booleanValue();
        String s = String.valueOf(v).trim();
        return "1".equals(s) || "true".equalsIgnoreCase(s);
    }

    public float ttsRate() {
        return Math.max(0.5f, Math.min(2.0f, f(K_TTS_RATE, 1.0f)));
    }

    /** 网页渲染工具（RENDER）是否可用，默认开。 */
    public boolean toolRenderOn() {
        return b(K_TOOL_RENDER, true);
    }

    /** 语音合成成文件（SAY）是否可用，默认开。 */
    public boolean toolSayOn() {
        return b(K_TOOL_SAY, true);
    }

    /** 本地音乐生成（MUSIC）是否可用，默认开。 */
    public boolean toolMusicOn() {
        return b(K_TOOL_MUSIC, true);
    }

    /** 视频生成（派给电脑执行）是否可用，默认开。 */
    public boolean toolVideoOn() {
        return b(K_TOOL_VIDEO, true);
    }

    /** 电脑端接口地址，例如 http://192.168.1.20:11434；空串表示还没配。 */
    public String pcUrl() {
        String s = str(K_PC_URL, "");
        return s == null ? "" : s.trim();
    }

    /** 电脑端访问令牌（电脑端设了令牌就必须填，否则会被拒）。 */
    public String pcToken() {
        String s = str(K_PC_TOKEN, "");
        return s == null ? "" : s.trim();
    }

    /** 允许 AI 动文件（写、改、移动、删、生成媒体文件）是否可用，默认开。 */
    /**
     * 写文件权限只有一个真实开关（allow_write）。
     * 以前这里是独立的 tool_write_on，界面上是两处勾选框，必须两个都开才能写，
     * 用户完全没有线索、也查不出为什么写不进去。现在统一到 allow_write。
     */
    public boolean toolWriteOn() {
        return allowWrite();
    }

    public boolean audioNative() {
        Object v = sp.getAll().get(K_AUDIO_NATIVE);
        if (v == null) return false;
        if (v instanceof Boolean) return ((Boolean) v).booleanValue();
        String s = String.valueOf(v).trim();
        return "1".equals(s) || "true".equalsIgnoreCase(s);
    }

    public String audioMmproj() {
        return str(K_AUDIO_MMPROJ, "");
    }

    /** 用户指定的向量模型；空串表示交给 Embed 自动挑。 */
    public String embedModel() {
        return str(K_EMBED_MODEL, "");
    }
}