package com.codeagent.local;

/**
 * App 内置的模型下载目录：按「功能」分组，每个功能下列出它真正需要的文件。
 *
 * 实测口径（本版）：2026-12-28 对每一条下载地址做 HTTP Range 请求（bytes=0-0），
 * 读 Content-Range 里的总字节数，换算成 MiB 写进标签；48 条全部 206 且拿到真实长度。
 * 标签里的体积＝实测字节数，不是估算，也不是照抄仓库页面。
 *
 * 功能 ↔ 文件 对照（缺哪个功能就用不了，日志里能对上）：
 *   ① 对话 / 写代码 / 改文件     → 主模型（.gguf）
 *   ② 看懂图片 / 看视频（抽帧）   → 主模型 + 对应的视觉投影器（mmproj）
 *   ③ 听懂音频（不先转文字）      → 全能模型（LFM3-Omni / Qwen2.5-Omni）+ 它的 mmproj
 *   ④ 语音转文字 / 视频音轨      → whisper ggml（与主模型互不相干）
 *   ⑤ 记忆 / 知识库向量检索       → 向量模型（embedding）
 *   ⑥ 本地出图                   → 扩散模型单文件（stable-diffusion.cpp）
 *   ⑦ 子模型分工（代码 / 结构化） → 独立子模型槽
 *   ⑧ 本地做音乐                 → Stable Audio 3 GGUF（audio.cpp 引擎，44.1kHz 立体声）
 *   ⑨ 文字识别（OCR）            → PaddleOCR-VL 1.6 GGUF + 它自己的投影器
 *                                 （llama.cpp 的 paddleocr 架构，不吃对话模板，提示词是固定前缀、温度 0；
 *                                  绑到设置里的「识别模型（OCR）」独立槽位，不占主模型槽）
 *   不需要任何模型文件的功能：朗读（系统 TTS 引擎）、文档解析（内置解析器）、
 *   图片裁剪/格式转换、离线文本处理工具、内置规则合成音乐（没装 ⑧ 时的兜底）。
 *
 * 结构约束（SettingsModelPage.modelDialog 依赖）：
 *   1) 每项固定三元素 {标签, 下载地址, 落地文件名}
 *   2) 最后一项必须是 {"自定义下载链接…", "", ""}，UI 用 labels.length-1 判定自定义入口
 *   3) 落地文件名必须互不重复：不同仓库里同名的 mmproj-F16.gguf 靠本地名区分，
 *      否则先下的那个会被后下的覆盖，主模型和投影器就对不上了
 */
public final class ModelCatalog {

    private static final String MIRROR = "https://hf-mirror.com/";

    private ModelCatalog() {
    }

    private static final String[][] ITEMS = {
            // ==================== ① 对话 / 写代码 / 改文件：主模型 ====================
            {
                    "①主模型·16G档 Qwen3.5-9B UD-Q4_K_XL（5.56G，本机最强，可用内存 8G 以上再上）",
                    MIRROR + "unsloth/Qwen3.5-9B-GGUF/resolve/main/Qwen3.5-9B-UD-Q4_K_XL.gguf",
                    "Qwen3.5-9B-UD-Q4_K_XL.gguf"
            },
            {
                    "①主模型·16G档省内存 Qwen3.5-9B UD-Q3_K_XL（4.71G，可用内存 6～7G 就选这档，别硬上 Q4）",
                    MIRROR + "unsloth/Qwen3.5-9B-GGUF/resolve/main/Qwen3.5-9B-UD-Q3_K_XL.gguf",
                    "Qwen3.5-9B-UD-Q3_K_XL.gguf"
            },
            {
                    "①主模型·12G档 Qwen3.5-4B UD-Q4_K_XL（2.71G，日常主力，推荐）",
                    MIRROR + "unsloth/Qwen3.5-4B-GGUF/resolve/main/Qwen3.5-4B-UD-Q4_K_XL.gguf",
                    "Qwen3.5-4B-UD-Q4_K_XL.gguf"
            },
            {
                    "①主模型·12G档省内存 Qwen3.5-4B Q4_K_M（2.55G，标准量化，速度略快）",
                    MIRROR + "unsloth/Qwen3.5-4B-GGUF/resolve/main/Qwen3.5-4B-Q4_K_M.gguf",
                    "Qwen3.5-4B-Q4_K_M.gguf"
            },
            {
                    "①主模型·12G档工具调用 Spark-X2.6-4B Q4_K_M（3.30G，官方：架构同 X2.5、原生 spark2_5 需 llama.cpp b10829+、思考档 none/low/high；官方自称对标 9B 级）",
                    MIRROR + "XHToken/Spark-X2.6-4B-GGUF/resolve/main/Spark-X2.6-4B-Q4_K_M.gguf",
                    "Spark-X2.6-4B-Q4_K_M.gguf"
            },
            {
                    "①主模型·8G档 Qwen3.5-2B UD-Q4_K_XL（1.25G，8G 机主力）",
                    MIRROR + "unsloth/Qwen3.5-2B-GGUF/resolve/main/Qwen3.5-2B-UD-Q4_K_XL.gguf",
                    "Qwen3.5-2B-UD-Q4_K_XL.gguf"
            },
            {
                    "①主模型·极简 Qwen3.5-0.8B UD-Q4_K_XL（521M，最快，质量最低，只够短问答）",
                    MIRROR + "unsloth/Qwen3.5-0.8B-GGUF/resolve/main/Qwen3.5-0.8B-UD-Q4_K_XL.gguf",
                    "Qwen3.5-0.8B-UD-Q4_K_XL.gguf"
            },

            // ==================== ② 看懂图片 / 看视频：视觉投影器（与主模型配套）====================
            {
                    "②视觉投影器·配 0.8B mmproj-F16（195M，配上面的 0.8B 主模型）",
                    MIRROR + "unsloth/Qwen3.5-0.8B-GGUF/resolve/main/mmproj-F16.gguf",
                    "mmproj-Qwen3.5-0.8B-F16.gguf"
            },
            {
                    "②视觉投影器·配 2B mmproj-F16（637M，配 2B 主模型）",
                    MIRROR + "unsloth/Qwen3.5-2B-GGUF/resolve/main/mmproj-F16.gguf",
                    "mmproj-Qwen3.5-2B-F16.gguf"
            },
            {
                    "②视觉投影器·配 4B mmproj-F16（641M，配 4B 主模型）",
                    MIRROR + "unsloth/Qwen3.5-4B-GGUF/resolve/main/mmproj-F16.gguf",
                    "mmproj-Qwen3.5-4B-F16.gguf"
            },
            {
                    "②视觉投影器·配 9B mmproj-F16（876M，配 9B 主模型）",
                    MIRROR + "unsloth/Qwen3.5-9B-GGUF/resolve/main/mmproj-F16.gguf",
                    "mmproj-Qwen3.5-9B-F16.gguf"
            },

            {
                    "②口袋多模态·MiniCPM-V 4.6 Q4_K_M（505M，1.3B 端侧视觉，官方主推手机跑；配下面 mmproj 才成对）",
                    MIRROR + "openbmb/MiniCPM-V-4.6-gguf/resolve/main/MiniCPM-V-4_6-Q4_K_M.gguf",
                    "MiniCPM-V-4_6-Q4_K_M.gguf"
            },
            {
                    "②口袋多模态投影器 MiniCPM-V 4.6 mmproj-f16（1057M，SigLIP2 视觉塔，必须配上一项）",
                    MIRROR + "openbmb/MiniCPM-V-4.6-gguf/resolve/main/mmproj-model-f16.gguf",
                    "mmproj-MiniCPM-V-4_6-f16.gguf"
            },

            // ==================== ③ 听懂音频：全能模型（自带音频塔）====================
            {
                    "③全能·8G档 LFM3-Omni-2B Q4_K_M（1.02G，一个模型吃文本/看图/听音频/看视频）",
                    MIRROR + "LiquidAI/LFM3-Omni-2B-GGUF/resolve/main/LFM3-Omni-2B-Q4_K_M.gguf",
                    "LFM3-Omni-2B-Q4_K_M.gguf"
            },
            {
                    "③全能投影器 LFM3-Omni-2B mmproj Q8_0（483M，视觉+音频一体，必配上一项）",
                    MIRROR + "LiquidAI/LFM3-Omni-2B-GGUF/resolve/main/mmproj-LFM3-Omni-2B-Q8_0.gguf",
                    "mmproj-LFM3-Omni-2B-Q8_0.gguf"
            },
            {
                    "③全能备选·12G档 Qwen2.5-Omni-3B Q4_K_M（1.96G，另一套 Omni 路线）",
                    MIRROR + "ggml-org/Qwen2.5-Omni-3B-GGUF/resolve/main/Qwen2.5-Omni-3B-Q4_K_M.gguf",
                    "Qwen2.5-Omni-3B-Q4_K_M.gguf"
            },
            {
                    "③全能备选投影器 mmproj-Qwen2.5-Omni-3B Q8_0（1.43G，很占内存，16G 机才考虑）",
                    MIRROR + "ggml-org/Qwen2.5-Omni-3B-GGUF/resolve/main/mmproj-Qwen2.5-Omni-3B-Q8_0.gguf",
                    "mmproj-Qwen2.5-Omni-3B-Q8_0.gguf"
            },

            // ==================== ④ 语音转文字：whisper ggml ====================
            {
                    "④转写·推荐 whisper large-v3-turbo q5_0（547M，中文明显好过 small，性价比最高）",
                    MIRROR + "ggerganov/whisper.cpp/resolve/main/ggml-large-v3-turbo-q5_0.bin",
                    "ggml-large-v3-turbo-q5_0.bin"
            },
            {
                    "④转写·高精度 whisper large-v3-turbo q8_0（834M，准确度再上一档，占内存）",
                    MIRROR + "ggerganov/whisper.cpp/resolve/main/ggml-large-v3-turbo-q8_0.bin",
                    "ggml-large-v3-turbo-q8_0.bin"
            },
            {
                    "④转写·通用 whisper small-q5_1（181M，设置页「直接下载推荐」就是这份）",
                    MIRROR + "ggerganov/whisper.cpp/resolve/main/ggml-small-q5_1.bin",
                    "ggml-small-q5_1.bin"
            },
            {
                    "④转写·全精度 whisper small（465M，纯 f16，速度慢一些）",
                    MIRROR + "ggerganov/whisper.cpp/resolve/main/ggml-small.bin",
                    "ggml-small.bin"
            },
            {
                    "④转写·最省 whisper base-q5_1（57M，快但中文弱，只适合环境音/短指令）",
                    MIRROR + "ggerganov/whisper.cpp/resolve/main/ggml-base-q5_1.bin",
                    "ggml-base-q5_1.bin"
            },

            // ==================== ⑤ 记忆 / 知识库向量检索 ====================
            {
                    "⑤向量·必配 bge-small-zh-v1.5 Q8_0（25M，中文最省，默认自动选中）",
                    MIRROR + "CompendiumLabs/bge-small-zh-v1.5-gguf/resolve/main/bge-small-zh-v1.5-q8_0.gguf",
                    "bge-small-zh-v1.5-q8_0.gguf"
            },
            {
                    "⑤向量·2026新 Qwen3-Embedding-0.6B Q8_0（610M，中文检索更强）",
                    MIRROR + "Qwen/Qwen3-Embedding-0.6B-GGUF/resolve/main/Qwen3-Embedding-0.6B-Q8_0.gguf",
                    "Qwen3-Embedding-0.6B-Q8_0.gguf"
            },
            {
                    "⑤向量·多语长文 bge-m3 Q8_0（605M，多语种、长段落检索）",
                    MIRROR + "gpustack/bge-m3-GGUF/resolve/main/bge-m3-Q8_0.gguf",
                    "bge-m3-Q8_0.gguf"
            },
            {
                    "⑤向量·大杯 Qwen3-Embedding-4B Q4_K_M（2.33G，24G 内存机型才划算）",
                    MIRROR + "Qwen/Qwen3-Embedding-4B-GGUF/resolve/main/Qwen3-Embedding-4B-Q4_K_M.gguf",
                    "Qwen3-Embedding-4B-Q4_K_M.gguf"
            },

            // ==================== ⑥ 本地出图（单文件扩散模型）====================
            {
                    "⑥出图·省内存 SD1.5 Q4_0（1.46G，8G 机型可用）",
                    MIRROR + "second-state/stable-diffusion-v1-5-GGUF/resolve/main/stable-diffusion-v1-5-pruned-emaonly-Q4_0.gguf",
                    "sd-v1-5-pruned-emaonly-Q4_0.gguf"
            },
            {
                    "⑥出图·推荐 SD1.5 Q8_0（1.64G，画质明显好于 Q4）",
                    MIRROR + "second-state/stable-diffusion-v1-5-GGUF/resolve/main/stable-diffusion-v1-5-pruned-emaonly-Q8_0.gguf",
                    "sd-v1-5-pruned-emaonly-Q8_0.gguf"
            },
            {
                    "⑥出图·高清 SDXL-Turbo Q8_0（3.82G，出图快、分辨率高，需 12G 以上）",
                    MIRROR + "OlegSkutte/sdxl-turbo-GGUF/resolve/main/sd_xl_turbo_1.0.q8_0.gguf",
                    "sd_xl_turbo_1.0.q8_0.gguf"
            },
            {
                    "⑥出图·大内存档 Z-Image-Turbo 扩散主干 Q4_K_M（3.59G，8 步出 1MP；三件套合计 9.15G，16G 手机装不下也别硬上，要 24G 或放电脑侧；必须再配下面同组的文本编码器 + VAE）",
                    MIRROR + "unsloth/Z-Image-Turbo-GGUF/resolve/main/z-image-turbo-Q4_K_M.gguf",
                    "z-image-turbo-Q4_K_M.gguf"
            },
            {
                    "⑥出图·Z-Image 文本编码器 Qwen3-4B fp8（5.25G，配上面主干；不装这条主干跑不起来；它比主干还大，16G 手机光这一条就吃满内存）",
                    MIRROR + "Comfy-Org/Z-Image-Turbo/resolve/main/split_files/text_encoders/qwen_3_4b_fp8_mixed.safetensors",
                    "qwen_3_4b_fp8_mixed.safetensors"
            },
            {
                    "⑥出图·Z-Image VAE ae.safetensors（320M，三件套最后一件）",
                    MIRROR + "Comfy-Org/Z-Image-Turbo/resolve/main/split_files/vae/ae.safetensors",
                    "z-image-ae.safetensors"
            },

            // ==================== ⑧ 本地做音乐（audio.cpp 引擎，真扩散/自回归模型）====================
            {
                    "⑧音乐·推荐 Stable Audio 3 Small Music q8_0（1605M，44.1kHz 立体声，单段最长 120 秒；本机实测 8 秒曲 28 秒出、60 秒曲 80 秒出）",
                    MIRROR + "audio-cpp/audio.cpp-gguf/resolve/main/Stable-Audio-3-Small-Music-GGUF/stable-audio-3-small-music-q8_0.gguf",
                    "stable-audio-3-small-music-q8_0.gguf"
            },
            {
                    "⑧音乐·音质优先 Stable Audio 3 Small Music f16（2249M，不压缩权重，内存多占 0.6G）",
                    MIRROR + "audio-cpp/audio.cpp-gguf/resolve/main/Stable-Audio-3-Small-Music-GGUF/stable-audio-3-small-music-f16.gguf",
                    "stable-audio-3-small-music-f16.gguf"
            },
            {
                    "⑧音乐·24G 或电脑侧 Stable Audio 3 Medium q8_0（3417M，16G 手机别装，装上也跑不动）",
                    MIRROR + "audio-cpp/audio.cpp-gguf/resolve/main/Stable-Audio-3-Medium-GGUF/stable-audio-3-medium-q8_0.gguf",
                    "stable-audio-3-medium-q8_0.gguf"
            },

            // ==================== ⑦ 子模型分工 ====================
            // ⑦ 不再单列 Spark-X2.6-4B：它与 ① 里那条是同一个权重（同一 URL、
            // 同一 3543441312 字节），只是换个文件名再下一次，白占 3.30G。
            // 要用它当子模型，把子模型槽直接指向 ① 已下好的那份文件即可。
            {
                    "⑦子模型·代码 MiniCPM5-2B Q4_K_M（1.45G，2.5B 打 4B 级，代码与工具调用强）",
                    MIRROR + "openbmb/MiniCPM5-2B-GGUF/resolve/main/MiniCPM5-2B-Q4_K_M.gguf",
                    "MiniCPM5-2B-Q4_K_M.gguf"
            },
            {
                    "⑦子模型·结构化看图 Ministral 3 3B 2512 UD-Q4_K_XL（2.04G，256K 上下文，读截图转 JSON 稳）",
                    MIRROR + "unsloth/Ministral-3-3B-Instruct-2512-GGUF/resolve/main/Ministral-3-3B-Instruct-2512-UD-Q4_K_XL.gguf",
                    "Ministral-3-3B-Instruct-2512-UD-Q4_K_XL.gguf"
            },
            {
                    "⑦结构化看图投影器 mmproj-Ministral 3 3B F16（801M，配上一项）",
                    MIRROR + "unsloth/Ministral-3-3B-Instruct-2512-GGUF/resolve/main/mmproj-F16.gguf",
                    "mmproj-Ministral-3-3B-F16.gguf"
            },

            // ==================== ⑨ 文字识别（OCR，独立槽位：arch=paddleocr，不吃对话模板）====================
            // 这一族和 ①~③ 的差别：它不聊天，提示词是固定前缀（OCR: / Table Recognition: …），温度 0。
            // 引擎（llama.cpp 1.2.0）里 paddleocr 架构和对应投影器都编进了 libmtmd，
            // 所以绑到「识别模型（OCR）」槽就能真跑，不用占主模型槽。
            {
                    "⑨识别·推荐 PaddleOCR-VL 1.6 GGUF（892M，专用 OCR 架构，中文/表格/公式/印章最对口；必须配下一条投影器）",
                    MIRROR + "PaddlePaddle/PaddleOCR-VL-1.6-GGUF/resolve/main/PaddleOCR-VL-1.6-GGUF.gguf",
                    "PaddleOCR-VL-1.6-GGUF.gguf"
            },
            {
                    "⑨识别·配套投影器 PaddleOCR-VL 1.6 mmproj（841M，和上一条成对；拿主模型的 mmproj 顶不了）",
                    MIRROR + "PaddlePaddle/PaddleOCR-VL-1.6-GGUF/resolve/main/PaddleOCR-VL-1.6-GGUF-mmproj.gguf",
                    "PaddleOCR-VL-1.6-GGUF-mmproj.gguf"
            },

            // ==================== 跨厂商备选：Gemma 4（多语种强，投影器带视觉+音频塔）====================
            {
                    "备选·多语 Gemma 4 E2B Q4_0（2.65G，2.3B 有效参数，能看图也能听音频）",
                    MIRROR + "ggml-org/gemma-4-E2B-it-GGUF/resolve/main/gemma-4-E2B-it-Q4_0.gguf",
                    "gemma-4-E2B-it-Q4_0.gguf"
            },
            {
                    "备选·多语 Gemma 4 E2B 投影器 mmproj Q8_0（532M，视觉+音频一体）",
                    MIRROR + "ggml-org/gemma-4-E2B-it-GGUF/resolve/main/mmproj-gemma-4-E2B-it-Q8_0.gguf",
                    "mmproj-gemma-4-E2B-F16.gguf"
            },
            {
                    "备选·多语 Gemma 4 E4B Q4_0（4.28G，官方量化）",
                    MIRROR + "ggml-org/gemma-4-E4B-it-GGUF/resolve/main/gemma-4-E4B-it-Q4_0.gguf",
                    "gemma-4-E4B-it-Q4_0.gguf"
            },
            {
                    "备选·多语 Gemma 4 E4B 投影器 mmproj Q8_0（534M，视觉+音频一体）",
                    MIRROR + "ggml-org/gemma-4-E4B-it-GGUF/resolve/main/mmproj-gemma-4-E4B-it-Q8_0.gguf",
                    "mmproj-gemma-4-E4B-F16.gguf"
            },
            {
                    "备选·24G+ Gemma 4 12B Q4_K_M（6.63G，大内存机型）",
                    MIRROR + "unsloth/gemma-4-12b-it-GGUF/resolve/main/gemma-4-12b-it-Q4_K_M.gguf",
                    "gemma-4-12b-it-Q4_K_M.gguf"
            },
            {
                    "备选·24G+ Gemma 4 12B 投影器 mmproj F16（167M，配 12B）",
                    MIRROR + "unsloth/gemma-4-12b-it-GGUF/resolve/main/mmproj-F16.gguf",
                    "mmproj-gemma-4-12B-F16.gguf"
            },

            // ==================== 兼容上一代（Qwen2.5，已验证可用；新机不必装）====================
            {
                    "兼容·上一代 Qwen2.5-Coder-1.5B Q4_K_M（1.04G，纯代码对话）",
                    MIRROR + "Qwen/Qwen2.5-Coder-1.5B-Instruct-GGUF/resolve/main/qwen2.5-coder-1.5b-instruct-q4_k_m.gguf",
                    "qwen2.5-coder-1.5b-instruct-q4_k_m.gguf"
            },
            {
                    "兼容·上一代 Qwen2.5-Coder-3B Q4_K_M（1.96G，纯代码更强）",
                    MIRROR + "Qwen/Qwen2.5-Coder-3B-Instruct-GGUF/resolve/main/qwen2.5-coder-3b-instruct-q4_k_m.gguf",
                    "qwen2.5-coder-3b-instruct-q4_k_m.gguf"
            },
            {
                    "兼容·上一代 Qwen2.5-1.5B Q4_K_M（1.04G，通用对话）",
                    MIRROR + "Qwen/Qwen2.5-1.5B-Instruct-GGUF/resolve/main/qwen2.5-1.5b-instruct-q4_k_m.gguf",
                    "qwen2.5-1.5b-instruct-q4_k_m.gguf"
            },

            {"自定义下载链接…", "", ""}
    };

    public static String[] labels() {
        String[] out = new String[ITEMS.length];
        for (int i = 0; i < ITEMS.length; i++) out[i] = ITEMS[i][0];
        return out;
    }

    public static String url(int i) {
        return (i >= 0 && i < ITEMS.length) ? ITEMS[i][1] : "";
    }

    public static String file(int i) {
        return (i >= 0 && i < ITEMS.length) ? ITEMS[i][2] : "model.gguf";
    }

    /**
     * 标签里哪些是真测出来的、哪些只是编辑判断，必须说清楚：
     * 「体积」是 2026-12-28 对下载地址做 Range(0-0) 请求、读 Content-Range 总长度换算的
     * （48 条全部 206 通过，GiB/MiB 按 1024 进制）；
     * 「档位/必配」是按内存算的；「稳 / 更快 / 更强 / 更对口」这类是主观体验描述，没在本机跑基准。
     */
    public static String evidenceNote() {
        return "口径说明：括号里的体积是 2026-12-28 对每条下载地址实测的字节数（Range 请求读 Content-Range，"
                + "MiB 按 1024 进制），当时 48 条全部 206 通过，没有一条是照抄仓库页面；"
                + "现在 49 条——去掉了一条与 ① 完全重复的 Spark 子模型项（同 URL、同 3543441312 字节，"
                + "换个文件名再下一次只白占 3.30G），要用它做子模型把槽指向 ① 那份即可；"
                + "另加了 ⑨ 的两条（PaddleOCR-VL 1.6 权重 935769056 字节 + 它的投影器 881770560 字节，"
                + "合计 1817545616 字节＝1.69 GiB，2027-01-01 现测 Range 206），"
                + "这两条不聊天、只识别，绑到「识别模型（OCR）」槽位。"
                + "①②③④⑤⑥⑦⑧⑨ 对应功能：①主模型（对话/代码）②视觉投影器与口袋多模态（看图/视频抽帧）"
                + "（②里 MiniCPM-V 4.6 是 OpenBMB 官方端侧版：Q4_K_M 505M + mmproj 1057M，成对才可用，"
                + "官方宣称 iOS/Android/HarmonyOS 三端可跑，需支持 SigLIP2 的新版 mtmd）"
                + "③全能模型（听音频）④whisper 转写 ⑤向量检索 ⑥本地出图 ⑦子模型 ⑧本地音乐 ⑨文字识别（OCR）。"
                + "⑨ 的识别链路是「专用权重 + 它自己的投影器」，跑起来和主模型互斥不加："
                + "识别时加载、跑完立刻释放，主模型槽不受影响；投影器不能跨族混用。"
                + "⑧ 的三条都是 audio.cpp 引擎能直接加载的 GGUF：Small Music q8_0 在本机（16G 骁龙）真跑过——"
                + "8 秒曲 28 秒、30 秒曲 35 秒、60 秒曲 80 秒，输出 44.1kHz 立体声；"
                + "Medium 要 24G 以上或放电脑侧，16G 手机会被系统杀掉，别硬上。"
                + "⑥ 的 Z-Image 三件套按实测字节合计 9817428935 字节＝9.14 GiB"
                + "（主干 3850130496 + 文本编码器 5631994051 + VAE 335304388），"
                + "16G 手机放不下，只标给 24G 机型或电脑侧；手机出图仍用 SD1.5 Q8_0（1763578176 字节）。"
                + "档位是按权重+投影器+KV+计算缓冲估的，KV 按各模型真实层结构算；"
                + "「稳/更快/更强」属主观描述，未跑基准，真实好坏以你自己机器上的速度与效果为准"
                + "（设置页「适配评估」会用本机实测数字复核）。"
                + "朗读用系统 TTS（不需要模型文件）；没装 ⑧ 时音乐退回内置规则合成（能出旋律但不是神经网络作曲）。";
    }
}
