package com.codeagent.local;

/** App 内置的模型下载目录（国内可直连的镜像）。 */
public final class ModelCatalog {

    private static final String MIRROR = "https://hf-mirror.com/";
    private static final String MS = "https://modelscope.cn/models/";

    private static final String[][] ITEMS = {
            {
                    "Qwen2.5-Coder-1.5B Q4_K_M（约1.0GB，推荐）",
                    MIRROR + "Qwen/Qwen2.5-Coder-1.5B-Instruct-GGUF/resolve/main/qwen2.5-coder-1.5b-instruct-q4_k_m.gguf",
                    "qwen2.5-coder-1.5b-instruct-q4_k_m.gguf"
            },
            {
                    "Qwen2.5-Coder-3B Q4_K_M（约1.9GB，更强）",
                    MIRROR + "Qwen/Qwen2.5-Coder-3B-Instruct-GGUF/resolve/main/qwen2.5-coder-3b-instruct-q4_k_m.gguf",
                    "qwen2.5-coder-3b-instruct-q4_k_m.gguf"
            },
            {
                    "Qwen2.5-1.5B Q4_K_M（约1.0GB，通用对话）",
                    MIRROR + "Qwen/Qwen2.5-1.5B-Instruct-GGUF/resolve/main/qwen2.5-1.5b-instruct-q4_k_m.gguf",
                    "qwen2.5-1.5b-instruct-q4_k_m.gguf"
            },
            {
                    "Qwen2.5-Coder-1.5B（魔搭 ModelScope 源）",
                    MS + "Qwen/Qwen2.5-Coder-1.5B-Instruct-GGUF/resolve/master/qwen2.5-coder-1.5b-instruct-q4_k_m.gguf",
                    "qwen2.5-coder-1.5b-instruct-q4_k_m.gguf"
            },
            {
                    "bge-small-zh 向量模型 Q8_0（26MB，语义重排/去重用，推荐搭配）",
                    MIRROR + "CompendiumLabs/bge-small-zh-v1.5-gguf/resolve/main/bge-small-zh-v1.5-q8_0.gguf",
                    "bge-small-zh-v1.5-q8_0.gguf"
            },
            {
                    "bge-small-zh 向量模型 Q4_K_M（15MB，更省内存）",
                    MIRROR + "CompendiumLabs/bge-small-zh-v1.5-gguf/resolve/main/bge-small-zh-v1.5-q4_k_m.gguf",
                    "bge-small-zh-v1.5-q4_k_m.gguf"
            },
            {"自定义下载链接…", "", ""}
    };

    private ModelCatalog() {
    }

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