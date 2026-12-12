package com.codeagent.local;

/**
 * 本地 llama.cpp 推理封装。原生库静态链接了整个 llama.cpp / ggml，单 so 无外部依赖。
 */
public final class LlmEngine {

    public static final boolean NATIVE_OK;

    static {
        boolean ok;
        try {
            System.loadLibrary("llamajni");
            ok = true;
        } catch (Throwable t) {
            ok = false;
        }
        NATIVE_OK = ok;
    }

    private static native long nLoad(String path, int nCtx, int nThreads);

    private static native void nFree(long h);

    private static native String nFormatChat(long h, String[] roles, String[] contents, boolean addAssistant,
                                             boolean noThink);

    private static native void nGenerate(long h, String prompt, int maxTokens, float temp,
                                         float topP, int topK, float repeatPenalty, int seed);

    /** 带图生成：prompt 里必须含图片占位符（marker），imagePath 是手机上图片的绝对路径。 */
    private static native void nGenerateImg(long h, String prompt, String imagePath, int maxTokens,
                                            float temp, float topP, int topK, float repeatPenalty, int seed);

    /** 加载视觉投影器（mmproj）。返回 "ok|marker|vision|audio"，失败返回空串。 */
    private static native String nLoadMmproj(long h, String path, int nThreads);

    /** 带音频生成：pcm 为模型采样率单声道 float（Omni 类模型才支持）。 */
    private static native void nGenerateAudio(long h, String prompt, float[] pcm, int maxTokens,
                                              float temp, float topP, int topK, float repeatPenalty, int seed);

    /** 模型要求的音频采样率（拿不到返回 0）。 */
    private static native int nAudioSampleRate(long h);

    private static native byte[] nSnapshot(long h);

    private static native void nCancel(long h);

    private static native String nLastError();

    private static native String nStats(long h);

    /** 批大小：多核大内存机型可以一次喂更多 token，prefill 更快；不写死 512。 */
    private static native void nSetBatch(int batch);

    // === 向量模型（embedding）接口，和生成模型完全分开 ===
    static native long nLoadEmbed(String path, int nCtx, int nThreads);

    static native float[] nEmbed(long h, String text);

    static native void nFreeEmbed(long h);

    private static native String nModelInfo(long h);

    private static native String nTemplateInfo(long h);

    /** 模型自带对话模板：长度|识别类型|原文前 600 字，用来判断模板有没有拼错。 */
    public String templateInfo() {
        if (handle == 0L) return "";
        try {
            String s = nTemplateInfo(handle);
            return s == null ? "" : s;
        } catch (Throwable t) {
            return "";
        }
    }

    /** 加载后立刻把模型真实结构写进 ModelProfile，供上下文/KV 预算使用。 */
    public String modelInfo() {
        if (handle == 0L) return "";
        try {
            String s = nModelInfo(handle);
            ModelProfile.parse(s);
            return s == null ? "" : s;
        } catch (Throwable t) {
            return "";
        }
    }

    private long handle = 0L;
    private volatile boolean running = false;
    private volatile String lastError = "";

    public boolean isLoaded() {
        return handle != 0L;
    }

    public boolean isRunning() {
        return running;
    }

    public String getLastError() {
        return lastError == null ? "" : lastError;
    }

    /** 清掉上一次的错误（比如视觉投影器挂载失败），免得后面每轮 stats 都挂着旧错。 */
    public void clearError() {
        lastError = "";
    }

    /** 上一轮的缓存复用/速度信息，例如「复用 2350 tok · 提示 820 ms · 120 tok · 7.3 tok/s」。 */
    public String stats() {
        if (handle == 0L || !NATIVE_OK) return "";
        try {
            String s = nStats(handle);
            return s == null ? "" : s;
        } catch (Throwable t) {
            return "";
        }
    }

    public synchronized boolean load(String path, int nCtx, int nThreads) {
        if (!NATIVE_OK) {
            lastError = "原生推理库未加载";
            return false;
        }
        if (handle != 0L) return true;
        try {
            // 批大小按线程数与上下文推导：线程越多、上下文越长，批可以开得越大。
            int batch = Math.max(128, Math.min(nThreads * 128, 1024));
            batch = Math.min(batch, Math.max(64, nCtx / 8));
            try {
                nSetBatch(batch);
            } catch (Throwable ignored) {
            }
            long h = nLoad(path, nCtx, nThreads);
            if (h == 0L) {
                lastError = nLastError();
                return false;
            }
            handle = h;
            // 拿到真实模型结构：层数/头数/原生上下限/权重体积，后面所有 KV 预算都按它算
            try {
                ModelProfile.parse(nModelInfo(h));
            } catch (Throwable ignored) {
            }
            return true;
        } catch (Throwable t) {
            lastError = String.valueOf(t.getMessage());
            return false;
        }
    }

    public synchronized void unload() {
        if (handle != 0L) {
            try {
                nFree(handle);
            } catch (Throwable ignored) {
            }
            handle = 0L;
            visionOk = false;
            audioOk = false;
            marker = "";
            ModelProfile.clear();
        }
    }

    // ---------------------------------------------------------------- 视觉（mmproj）
    private volatile boolean visionOk = false;
    private volatile boolean audioOk = false;
    private volatile String marker = "";
    private volatile String visionInfo = "";

    public boolean hasVision() {
        return visionOk && handle != 0L;
    }

    /** 这个投影器支不支持“直接听音频”（Qwen2.5-Omni 这一类才支持）。 */
    public boolean hasAudio() {
        return audioOk && handle != 0L;
    }

    /** 模型要求的音频采样率；拿不到返回 0。 */
    public int audioSampleRate() {
        if (handle == 0L) return 0;
        try {
            return nAudioSampleRate(handle);
        } catch (Throwable t) {
            return 0;
        }
    }

    public String visionMarker() {
        return marker.length() == 0 ? "<__media__>" : marker;
    }

    /** mmproj 的一句话描述，给日志/设置页用。 */
    public String visionInfo() {
        return visionInfo;
    }

    /**
     * 加载视觉投影器。必须和主模型同架构（Qwen2.5-VL 的 mmproj 不能配 LLaVA 的模型）。
     * 返回 true 表示真的能用图片；false 时 lastError 里有原因。
     */
    public synchronized boolean loadMmproj(String path, int threads) {
        visionOk = false;
        audioOk = false;
        marker = "";
        visionInfo = "";
        if (handle == 0L) {
            lastError = "主模型还没加载，mmproj 无处可挂";
            return false;
        }
        if (path == null || path.length() == 0) return false;
        try {
            String r = nLoadMmproj(handle, path, threads);
            if (r == null || r.length() == 0) {
                lastError = nLastError();
                return false;
            }
            String[] p = r.split("\\|");
            if (p.length < 4 || !"ok".equals(p[0])) {
                lastError = "mmproj 返回异常：" + r;
                return false;
            }
            marker = p[1];
            visionOk = "1".equals(p[2]);
            audioOk = "1".equals(p[3]);
            visionInfo = "投影器已加载 · marker " + marker
                    + " · 图片" + (visionOk ? "可用" : "不可用")
                    + " · 音频" + (audioOk ? "可用" : "不可用");
            if (!visionOk && !audioOk) lastError = "这个 mmproj 既不能看图也不能听音频，检查是否选错文件";
            return visionOk || audioOk;
        } catch (Throwable t) {
            lastError = String.valueOf(t.getMessage());
            return false;
        }
    }

    public String formatChat(String[] roles, String[] contents, boolean noThink) {
        if (handle == 0L) return "";
        try {
            String s = nFormatChat(handle, roles, contents, true, noThink);
            return s == null ? "" : s;
        } catch (Throwable t) {
            return "";
        }
    }

    /** 启动一次后台生成，返回立即。用 poll() 拿增量文本，用 isRunning() 判断结束。 */
    public void start(final String prompt, final int maxTokens, final float temp,
                      final float topP, final int topK, final float repeat, final int seed) {
        start(prompt, null, maxTokens, temp, topP, topK, repeat, seed);
    }

    /** 带图的一轮：imagePath 为空就退化成纯文本。 */
    public void start(final String prompt, final String imagePath, final int maxTokens,
                      final float temp, final float topP, final int topK,
                      final float repeat, final int seed) {
        startTurn(prompt, imagePath, null, maxTokens, temp, topP, topK, repeat, seed);
    }

    /** 带音频的一轮：pcm 必须是模型要求的采样率（见 audioSampleRate()），单声道 float。 */
    public void startWithAudio(final String prompt, final float[] pcm, final int maxTokens,
                              final float temp, final float topP, final int topK,
                              final float repeat, final int seed) {
        startTurn(prompt, null, pcm, maxTokens, temp, topP, topK, repeat, seed);
    }

    /**
     * 统一入口：一轮最多带一种媒体（图或音频）。mtmd 的 KV 里只保留当轮媒体，
     * 两种一起送没有意义也会浪费内存，这里就按「音频优先」定一个规则，上层负责提示用户。
     */
    public void startTurn(final String prompt, final String imagePath, final float[] pcm,
                          final int maxTokens, final float temp, final float topP,
                          final int topK, final float repeat, final int seed) {
        if (handle == 0L || running) return;
        running = true;
        final String img = imagePath;
        final float[] aud = (pcm != null && pcm.length > 0) ? pcm : null;
        Thread t = new Thread(new Runnable() {
            @Override
            public void run() {
                try {
                    if (aud != null && hasAudio()) {
                        nGenerateAudio(handle, prompt, aud, maxTokens, temp, topP, topK, repeat, seed);
                    } else if (img != null && img.length() > 0 && hasVision()) {
                        nGenerateImg(handle, prompt, img, maxTokens, temp, topP, topK, repeat, seed);
                    } else {
                        nGenerate(handle, prompt, maxTokens, temp, topP, topK, repeat, seed);
                    }
                } catch (Throwable t2) {
                    lastError = String.valueOf(t2.getMessage());
                } finally {
                    running = false;
                }
            }
        }, "llama-generate");
        t.setPriority(Thread.NORM_PRIORITY + 1);
        t.start();
    }

    public String poll() {
        if (handle == 0L) return "";
        try {
            byte[] b = nSnapshot(handle);
            if (b == null || b.length == 0) return "";
            String s = new String(b, "UTF-8");
            // 末尾如果刚好切在多字节字符中间，解码会留下一个替换符，去掉它免得闪现乱码
            int n = s.length();
            while (n > 0 && s.charAt(n - 1) == '\uFFFD') n--;
            return n == s.length() ? s : s.substring(0, n);
        } catch (Throwable t) {
            return "";
        }
    }

    public void cancel() {
        if (handle == 0L) return;
        try {
            nCancel(handle);
        } catch (Throwable ignored) {
        }
    }
}