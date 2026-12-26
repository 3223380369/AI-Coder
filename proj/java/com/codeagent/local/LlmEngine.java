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

    /**
     * 把新增的这一小段文本直接接在已有缓存后面，不重新分词历史。
     * 只在「本轮提示确实是在上一轮基础上往后接」时用，其余情况走 nGenerate 全量。
     */
    private static native boolean nAppend(long h, String delta);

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

    /** 图 + 音频同一轮（仅当投影器同时支持视觉与音频；提示词里两个 marker 先图后音）。 */
    private static native void nGenerateMulti(long h, String prompt, String image, float[] pcm,
                                              int maxTokens, float temp, float topP, int topK,
                                              float repeatPenalty, int seed);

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

    // volatile：生成线程要读它，卸载线程会写它，不加可能读到旧句柄去访问已经释放的内存
    private volatile long handle = 0L;
    private volatile boolean running = false;
    private volatile String lastError = "";
    /** 当前句柄是按哪个文件、多大上下文、几个线程加载的：这三样变了必须重载，否则设置改了不生效。 */
    private volatile String loadedPath = "";
    private volatile int loadedCtx = 0;
    private volatile int loadedThreads = 0;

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
        // 已经加载过：同一份模型同一套参数就直接用了；换了模型、或用户改了上下文/线程数，
        // 必须真的重新加载，否则界面上的设置只是显示，实际还在跑旧的。
        if (handle != 0L) {
            boolean same = path != null && path.equals(loadedPath)
                    && nCtx == loadedCtx && nThreads == loadedThreads;
            if (same) return true;
            unload();
        }
        try {
            // 批大小不能按「线程数 × 128」往大里开。
            // 8 线程算出来是 1024，一次前向光输出缓冲就要 1024 × 词表(约15万) × 4字节 ≈ 600MB，
            // 再加中间张量，native 堆会被撑到 5G 以上：4B 模型就把这台 16G 手机推进 swap 抖动，
            // 实测整机只剩 111MB 可用、swap 吃掉 4.3G，联网一问几分钟吐不出字。
            // 手机上 256 已经足够把 prefill 跑满带宽，再大只涨内存不涨速度。
            int batch = Math.max(64, Math.min(nThreads * 32, 256));
            batch = Math.min(batch, Math.max(32, nCtx / 32));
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
            loadedPath = path == null ? "" : path;
            loadedCtx = nCtx;
            loadedThreads = nThreads;
            // 拿到真实模型结构：层数/头数/原生上下限/权重体积，后面所有 KV 预算都按它算
            try {
                ModelProfile.parse(nModelInfo(h));
                // 记下这份结构属于哪个文件：评估页只按体积±5% 判断「已加载的是不是这个模型」，
                // 同目录两个差不多大的 gguf 会互相冒认，模型建议就会按错的结构算。
                ModelProfile.path = loadedPath;
                // 把逐层结构挂上去：混合线性注意力、滑动窗口这几类模型，光看「层数×KV头」会把
                // 缓存放大好几倍，能开 12 万上下文被估成只能开 3 万。读不到就保持 null，
                // 上层自动退回老口径，不做任何猜测。
                try {
                    ModelProfile.attachPlan(GgufMeta.read(loadedPath));
                    GgufMeta gm = ModelProfile.plan();
                    App.append("debug_pipeline.txt", "[内存预估] "
                            + (gm == null ? "没读到逐层结构，按稠密公式保守估"
                            : MemPlan.layerSummary(gm) + " · KV " + (MemPlan.perTokenKvBytes(gm) / 1024)
                            + "KB/token（含滑窗与线性层修正）"));
                } catch (Throwable ignored) {
                }
            } catch (Throwable ignored) {
            }
            return true;
        } catch (Throwable t) {
            lastError = String.valueOf(t.getMessage());
            return false;
        }
    }

    public synchronized void unload() {
        if (handle == 0L) return;
        // 正在生成时不能直接释放：生成线程还在用这个句柄，释放后它访问的是已回收的内存，
        // 表现出来就是随机的闪退。先叫停，等它自己退出；等不到就这次不卸，下次再说。
        if (running) {
            try {
                nCancel(handle);
            } catch (Throwable ignored) {
            }
            long deadline = System.currentTimeMillis() + 3000;
            while (running && System.currentTimeMillis() < deadline) {
                try {
                    Thread.sleep(50);
                } catch (InterruptedException ie) {
                    break;
                }
            }
            if (running) {
                lastError = "还在生成，这次先不卸载，避免崩溃";
                return;
            }
        }
        if (handle != 0L) {
            long rssBefore = Util.rssMb();
            try {
                nFree(handle);
            } catch (Throwable ignored) {
            }
            long rssAfter = Util.rssMb();
            if (rssBefore > 0 && rssAfter > 0) {
                long freed = rssBefore - rssAfter;
                // 卸载不能只看「函数返回了」：原生释放可能因为线程/超时变成空操作。
                // 这里按真实常驻内存变化核对一次，还回去了就记一笔，没还回去也记一笔（下次加载前会再压一次）。
                App.append("debug_pipeline.txt", "[卸载核对] " + loadedPath + "：常驻 "
                        + rssBefore + "MB → " + rssAfter + "MB（还回 " + freed + "MB）");
                if (freed < 64) {
                    App.append("debug_pipeline.txt", "[卸载核对] 释放量偏小，可能没真正还回内存");
                }
            }
            handle = 0L;
            loadedPath = "";
            loadedCtx = 0;
            loadedThreads = 0;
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

    /**
     * 登记「本轮只需要把这段新内容接在缓存后面」，配合 start() 使用。
     * 不调用它、或调用后原生侧判断接不上，都会自动退回整段重喂，不影响正确性。
     */
    public void append(String delta) {
        if (handle == 0L) return;
        try {
            nAppend(handle, delta == null ? "" : delta);
        } catch (Throwable ignored) {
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
     * 统一入口：图音同轮只在「同一个投影器同时支持视觉和音频」（Omni 类）时成立，
     * 这时两个媒体按「先图后音」一起送；否则按音频优先，另一种媒体由上层转成文字。
     */
    public void startTurn(final String prompt, final String imagePath, final float[] pcm,
                          final int maxTokens, final float temp, final float topP,
                          final int topK, final float repeat, final int seed) {
        // 同一时刻只允许一路生成：界面、本机接口、探针是三个不同线程的入口，
        // 以前这里是「先看再置位」，两路几乎同时进来会双双通过，然后一起写同一个上下文，
        // 结果就是进程里偶发崩、或者其中一路永远收不到字。现在把判断和置位放进同一把锁，
        // 第二路直接拿不到启动权，由调用方按「引擎忙」如实告诉用户。
        synchronized (this) {
            if (handle == 0L || running) return;
            running = true;
        }
        final String img = imagePath;
        final float[] aud = (pcm != null && pcm.length > 0) ? pcm : null;
        Thread t = new Thread(new Runnable() {
            @Override
            public void run() {
                try {
                    boolean hasImg = img != null && img.length() > 0 && hasVision();
                    boolean hasAud = aud != null && hasAudio();
                    if (hasImg && hasAud) {
                        nGenerateMulti(handle, prompt, img, aud, maxTokens, temp, topP, topK, repeat, seed);
                    } else if (hasAud) {
                        nGenerateAudio(handle, prompt, aud, maxTokens, temp, topP, topK, repeat, seed);
                    } else if (hasImg) {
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