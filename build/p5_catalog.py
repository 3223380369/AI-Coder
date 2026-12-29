# -*- coding: utf-8 -*-
"""0.5.11：按 2026-12 最新模型重写内置下载目录，并让向量模型可由用户指定。"""
import io, os, sys

ROOT = r'D:\codeagent\proj\java\com\codeagent\local'

def read(p):
    with io.open(p, 'r', encoding='utf-8') as f:
        return f.read()

def write(p, s):
    with io.open(p, 'w', encoding='utf-8', newline='') as f:
        f.write(s)

def sub(s, old, new, tag, path=''):
    c = s.count(old)
    assert c == 1, '%s 匹配 %d 次（应为 1） in %s' % (tag, c, path)
    return s.replace(old, new, 1)

# ---------- 1. ModelCatalog.java 整体重写 ----------
CAT = u'''package com.codeagent.local;

/**
 * App 内置的模型下载目录（国内可直连的 hf-mirror 镜像）。
 *
 * 全部链接在 2026-12-24 逐条 HEAD 实测：HTTP 200 且拿到真实 Content-Length，体积按实测字节换算。
 * 目录按「能力 + 内存档位」组织，同一个档位里主模型和它的 mmproj 成对出现，下到同一 models 目录即自动配对。
 *
 * 2026-12 的新变化（本版据此重排）：
 *   1) LFM3-Omni-2B 出世：2.17B 单模型同时吃文本/图像/音频/视频，32K 上下文，适合 8G 机（一个模型顶掉 ASR+VLM+LLM）
 *   2) Gemma 4 E2B/E4B 官方 mmproj 已同时含视觉与音频塔，一挂即能"听"
 *   3) whisper large-v3-turbo-q5_0 只有 547M，全面优于同体积的 medium
 *   4) Qwen3-Embedding-0.6B 在 2026 评测里压过 bge-m3（中文检索）
 *
 * 结构约束（SettingsModelPage.modelDialog 依赖）：
 *   1) 每项固定三元素 {标签, 下载地址, 落地文件名}
 *   2) 最后一项必须是 {"自定义下载链接…", "", ""}，UI 用 labels.length-1 判定自定义入口
 */
public final class ModelCatalog {

    private static final String MIRROR = "https://hf-mirror.com/";

    private ModelCatalog() {
    }

    private static final String[][] ITEMS = {
            // ===== 2026-12 全能款：一个模型同时看图、听声音、读视频，8G 机首选 =====
            {
                    "【全能·2026新】LFM3-Omni-2B Q4_K_M（1.10G，文本+看图+听音频+看视频，32K 上下文）",
                    MIRROR + "LiquidAI/LFM3-Omni-2B-GGUF/resolve/main/LFM3-Omni-2B-Q4_K_M.gguf",
                    "LFM3-Omni-2B-Q4_K_M.gguf"
            },
            {
                    "【全能·2026新】LFM3-Omni-2B 投影器 mmproj Q8_0（483M，视觉+音频一体，必配上一项）",
                    MIRROR + "LiquidAI/LFM3-Omni-2B-GGUF/resolve/main/mmproj-LFM3-Omni-2B-Q8_0.gguf",
                    "mmproj-LFM3-Omni-2B-Q8_0.gguf"
            },

            // ===== 轻量档：8G 内存手机，可用内存约 4～5G =====
            {
                    "【轻量档·8G】Qwen3.5-2B UD-Q4_K_XL（1.25G，中文对话稳，看图需配下面的 2B 投影器）",
                    MIRROR + "unsloth/Qwen3.5-2B-GGUF/resolve/main/Qwen3.5-2B-UD-Q4_K_XL.gguf",
                    "Qwen3.5-2B-UD-Q4_K_XL.gguf"
            },
            {
                    "【轻量档·8G】视觉投影器 mmproj for Qwen3.5-2B（637M，配 2B 主模型）",
                    MIRROR + "unsloth/Qwen3.5-2B-GGUF/resolve/main/mmproj-F16.gguf",
                    "mmproj-Qwen3.5-2B-F16.gguf"
            },
            {
                    "【轻量档·8G】Qwen3.5-0.8B UD-Q4_K_XL（533M，极低配兜底，响应最快）",
                    MIRROR + "unsloth/Qwen3.5-0.8B-GGUF/resolve/main/Qwen3.5-0.8B-UD-Q4_K_XL.gguf",
                    "Qwen3.5-0.8B-UD-Q4_K_XL.gguf"
            },
            {
                    "【轻量档·8G】视觉投影器 mmproj for Qwen3.5-0.8B（195M，配 0.8B 主模型）",
                    MIRROR + "unsloth/Qwen3.5-0.8B-GGUF/resolve/main/mmproj-F16.gguf",
                    "mmproj-Qwen3.5-0.8B-F16.gguf"
            },

            // ===== 标准档：12G 内存手机，可用内存约 6～7G =====
            {
                    "【标准档·12G】Qwen3.5-4B Q4_K_M（2.55G，省内存版主模型）",
                    MIRROR + "unsloth/Qwen3.5-4B-GGUF/resolve/main/Qwen3.5-4B-Q4_K_M.gguf",
                    "Qwen3.5-4B-Q4_K_M.gguf"
            },
            {
                    "【标准档·12G】Qwen3.5-4B UD-Q4_K_XL（2.71G，同档更强，推荐）",
                    MIRROR + "unsloth/Qwen3.5-4B-GGUF/resolve/main/Qwen3.5-4B-UD-Q4_K_XL.gguf",
                    "Qwen3.5-4B-UD-Q4_K_XL.gguf"
            },
            {
                    "【标准档·12G】视觉投影器 mmproj for Qwen3.5-4B（641M，配 4B 主模型）",
                    MIRROR + "unsloth/Qwen3.5-4B-GGUF/resolve/main/mmproj-F16.gguf",
                    "mmproj-Qwen3.5-4B-F16.gguf"
            },

            // ===== 旗舰档：16G 及以上，可用内存约 8～9G =====
            {
                    "【旗舰档·16G】Qwen3.5-9B UD-Q4_K_XL（5.56G，本机最强主模型）",
                    MIRROR + "unsloth/Qwen3.5-9B-GGUF/resolve/main/Qwen3.5-9B-UD-Q4_K_XL.gguf",
                    "Qwen3.5-9B-UD-Q4_K_XL.gguf"
            },
            {
                    "【旗舰档·16G】视觉投影器 mmproj for Qwen3.5-9B（875M，配 9B 主模型）",
                    MIRROR + "unsloth/Qwen3.5-9B-GGUF/resolve/main/mmproj-F16.gguf",
                    "mmproj-Qwen3.5-9B-F16.gguf"
            },

            // ===== 跨厂商备选：Gemma 4（多语种强，官方投影器同时带视觉塔与音频塔）=====
            {
                    "【备选·2026新】Gemma 4 E2B Q4_0（2.65G，2.3B 有效参数，能看图也能听音频）",
                    MIRROR + "ggml-org/gemma-4-E2B-it-GGUF/resolve/main/gemma-4-E2B-it-Q4_0.gguf",
                    "gemma-4-E2B-it-Q4_0.gguf"
            },
            {
                    "【备选·2026新】Gemma 4 E2B 投影器 mmproj Q8_0（532M，视觉+音频一体）",
                    MIRROR + "ggml-org/gemma-4-E2B-it-GGUF/resolve/main/mmproj-gemma-4-E2B-it-Q8_0.gguf",
                    "mmproj-gemma-4-E2B-F16.gguf"
            },
            {
                    "【备选·跨厂商】Gemma 4 E4B Q4_0（4.28G，官方量化，质量优于社区版）",
                    MIRROR + "ggml-org/gemma-4-E4B-it-GGUF/resolve/main/gemma-4-E4B-it-Q4_0.gguf",
                    "gemma-4-E4B-it-Q4_0.gguf"
            },
            {
                    "【备选·跨厂商】Gemma 4 E4B 投影器 mmproj Q8_0（534M，视觉+音频一体）",
                    MIRROR + "ggml-org/gemma-4-E4B-it-GGUF/resolve/main/mmproj-gemma-4-E4B-it-Q8_0.gguf",
                    "mmproj-gemma-4-E4B-F16.gguf"
            },
            {
                    "【备选·24G+】Gemma 4 12B Q4_K_M（6.63G，大内存机型可用）",
                    MIRROR + "unsloth/gemma-4-12b-it-GGUF/resolve/main/gemma-4-12b-it-Q4_K_M.gguf",
                    "gemma-4-12b-it-Q4_K_M.gguf"
            },
            {
                    "【备选·24G+】Gemma 4 12B 投影器 mmproj（167M，配 12B）",
                    MIRROR + "unsloth/gemma-4-12b-it-GGUF/resolve/main/mmproj-F16.gguf",
                    "mmproj-gemma-4-12B-F16.gguf"
            },

            // ===== 向量检索（语义记忆/去重/重排）：三选一，装完在「模型管理」里点「设为向量」=====
            {
                    "【向量·必配】bge-small-zh-v1.5 Q8_0（25M，中文向量最省，默认自动选中）",
                    MIRROR + "CompendiumLabs/bge-small-zh-v1.5-gguf/resolve/main/bge-small-zh-v1.5-q8_0.gguf",
                    "bge-small-zh-v1.5-q8_0.gguf"
            },
            {
                    "【向量·2026新】Qwen3-Embedding-0.6B Q8_0（610M，2026 评测中文检索强于 bge-m3）",
                    MIRROR + "Qwen/Qwen3-Embedding-0.6B-GGUF/resolve/main/Qwen3-Embedding-0.6B-Q8_0.gguf",
                    "Qwen3-Embedding-0.6B-Q8_0.gguf"
            },
            {
                    "【向量·多语长文】bge-m3 Q8_0（605M，多语种、长段落）",
                    MIRROR + "gpustack/bge-m3-GGUF/resolve/main/bge-m3-Q8_0.gguf",
                    "bge-m3-Q8_0.gguf"
            },

            // ===== 语音转写（whisper.cpp，吃 ggml-*.bin）=====
            {
                    "【语音转写·推荐】whisper large-v3-turbo q5_0（547M，2026 最优性价比，中文明显好于 small）",
                    MIRROR + "ggerganov/whisper.cpp/resolve/main/ggml-large-v3-turbo-q5_0.bin",
                    "ggml-large-v3-turbo-q5_0.bin"
            },
            {
                    "【语音转写·全精度】whisper large-v3-turbo（1.51G，准确度顶配，16G 以上）",
                    MIRROR + "ggerganov/whisper.cpp/resolve/main/ggml-large-v3-turbo.bin",
                    "ggml-large-v3-turbo.bin"
            },
            {
                    "【语音转写·极速】whisper ggml-small（465M，牺牲一点准确度换速度）",
                    MIRROR + "ggerganov/whisper.cpp/resolve/main/ggml-small.bin",
                    "ggml-small.bin"
            },

            // ===== 本地出图（单文件模型；当前后端不支持 FLUX 那种多文件拼装）=====
            {
                    "【出图·省内存】Stable Diffusion 1.5 Q4_0（1.46G，8G 机型可用）",
                    MIRROR + "second-state/stable-diffusion-v1-5-GGUF/resolve/main/stable-diffusion-v1-5-pruned-emaonly-Q4_0.gguf",
                    "sd-v1-5-pruned-emaonly-Q4_0.gguf"
            },
            {
                    "【出图·推荐】Stable Diffusion 1.5 Q8_0（1.64G，画质更好）",
                    MIRROR + "second-state/stable-diffusion-v1-5-GGUF/resolve/main/stable-diffusion-v1-5-pruned-emaonly-Q8_0.gguf",
                    "sd-v1-5-pruned-emaonly-Q8_0.gguf"
            },
            {
                    "【出图·高清】SDXL-Turbo Q8_0（3.82G，出图快，需 12G 以上）",
                    MIRROR + "OlegSkutte/sdxl-turbo-GGUF/resolve/main/sd_xl_turbo_1.0.q8_0.gguf",
                    "sd_xl_turbo_1.0.q8_0.gguf"
            },

            // ===== 上一代兼容（Qwen2.5，已验证可用；新机不必装）=====
            {
                    "【兼容·上一代】Qwen2.5-Coder-1.5B Q4_K_M（1.04G，纯代码对话）",
                    MIRROR + "Qwen/Qwen2.5-Coder-1.5B-Instruct-GGUF/resolve/main/qwen2.5-coder-1.5b-instruct-q4_k_m.gguf",
                    "qwen2.5-coder-1.5b-instruct-q4_k_m.gguf"
            },
            {
                    "【兼容·上一代】Qwen2.5-Coder-3B Q4_K_M（1.96G，纯代码更强）",
                    MIRROR + "Qwen/Qwen2.5-Coder-3B-Instruct-GGUF/resolve/main/qwen2.5-coder-3b-instruct-q4_k_m.gguf",
                    "qwen2.5-coder-3b-instruct-q4_k_m.gguf"
            },
            {
                    "【兼容·上一代】Qwen2.5-1.5B Q4_K_M（1.04G，通用对话）",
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
}
'''
p = os.path.join(ROOT, 'ModelCatalog.java')
write(p, CAT)
print('ModelCatalog.java 重写完成')

# ---------- 2. Prefs：新增向量模型路径 ----------
p = os.path.join(ROOT, 'Prefs.java')
s = read(p)
s = sub(s,
        u'    public static final String K_AUDIO_MMPROJ = "audio_mmproj_path";',
        u'    public static final String K_AUDIO_MMPROJ = "audio_mmproj_path";\n'
        u'    /** 向量模型路径：留空就按文件名自动挑最小的，指定了就只用它。 */\n'
        u'    public static final String K_EMBED_MODEL = "embed_model_path";',
        'Prefs.K_EMBED_MODEL', p)
s = sub(s,
        u'    public String audioMmproj() {\n        return str(K_AUDIO_MMPROJ, "");\n    }',
        u'    public String audioMmproj() {\n        return str(K_AUDIO_MMPROJ, "");\n    }\n\n'
        u'    /** 用户指定的向量模型；空串表示交给 Embed 自动挑。 */\n'
        u'    public String embedModel() {\n        return str(K_EMBED_MODEL, "");\n    }',
        'Prefs.embedModel', p)
write(p, s)
print('Prefs.java OK')

# ---------- 3. Embed：优先用指定的向量模型 ----------
p = os.path.join(ROOT, 'Embed.java')
s = read(p)
s = sub(s,
        u'        String path = pickModel();',
        u'        String path = preferred();\n        if (path == null) path = pickModel();',
        'Embed.pickModel call', p)
s = sub(s,
        u'    /** 在 models 目录里按文件名特征挑一个向量模型；优先小的 q8/q4，省内存。 */',
        u'    /** 用户在「模型管理」里点过「设为向量」就用它；文件被删了就回落到自动挑。 */\n'
        u'    private static String preferred() {\n'
        u'        android.content.Context c = App.ctx();\n'
        u'        if (c == null) return null;\n'
        u'        String p = new Prefs(c).embedModel();\n'
        u'        if (p == null || p.length() == 0) return null;\n'
        u'        File f = new File(p);\n'
        u'        return f.isFile() ? p : null;\n'
        u'    }\n\n'
        u'    /** 在 models 目录里按文件名特征挑一个向量模型；优先小的 q8/q4，省内存。 */',
        'Embed.preferred', p)
write(p, s)
print('Embed.java OK')

# ---------- 4. 模型管理页：显示/绑定/解绑向量模型 ----------
p = os.path.join(ROOT, 'SettingsModelMgrPage.java')
s = read(p)
s = sub(s,
        u'        if (absPath.equals(prefs.asrModel())) sb.append("语音转写 ");',
        u'        if (absPath.equals(prefs.asrModel())) sb.append("语音转写 ");\n'
        u'        if (absPath.equals(prefs.embedModel())) sb.append("向量模型 ");',
        'roleOf.embed', p)
s = sub(s,
        u'        if (absPath.equals(prefs.asrModel())) prefs.setStr(Prefs.K_ASR_MODEL, "");',
        u'        if (absPath.equals(prefs.asrModel())) prefs.setStr(Prefs.K_ASR_MODEL, "");\n'
        u'        if (absPath.equals(prefs.embedModel())) prefs.setStr(Prefs.K_EMBED_MODEL, "");',
        'unbind.embed', p)
anchor = u'            btns.addView(ui.button("删除", new OnClickListener() {'
newbtn = (u'            btns.addView(ui.button("设为向量", new OnClickListener() {\n'
          u'                public void onClick(View v) {\n'
          u'                    String lower = f.getName().toLowerCase(java.util.Locale.US);\n'
          u'                    if (lower.startsWith("mmproj") || lower.endsWith(".bin")) {\n'
          u'                        Toast.makeText(ctx, "投影器和语音文件不能当向量模型", Toast.LENGTH_LONG).show();\n'
          u'                        return;\n'
          u'                    }\n'
          u'                    prefs.setStr(Prefs.K_EMBED_MODEL, f.getAbsolutePath());\n'
          u'                    Toast.makeText(ctx, "已设为向量模型：" + f.getName()\n'
          u'                            + "（对话页重新进入后生效）", Toast.LENGTH_LONG).show();\n'
          u'                    rebuildModelList();\n'
          u'                }\n'
          u'            }));\n')
s = sub(s, anchor, newbtn + anchor, 'btn.embed', p)
write(p, s)
print('SettingsModelMgrPage.java OK')
print('ALL DONE')
