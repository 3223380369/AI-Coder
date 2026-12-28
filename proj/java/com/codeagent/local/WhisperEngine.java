package com.codeagent.local;

/**
 * 本地语音识别（whisper.cpp）的 Java 桥。
 * 音频由 AudioDecode 解码成 16kHz 单声道 float[] 再交给它，容器格式在 Java 侧解决。
 * 模型、线程都从设置里来，换 32G 机器只要调线程/换更大的 ggml 就行，代码不用改。
 */
public class WhisperEngine {

    /** 原生库加载失败不抛出去：主界面一 new 这个类就会触发静态块，
     *  以前 so 缺失会抛 UnsatisfiedLinkError 直接把整个界面带崩。 */
    private static volatile boolean libOk = false;
    private static String libErr = "";

    static {
        try {
            System.loadLibrary("whisperjni");
            libOk = true;
        } catch (Throwable t) {
            libOk = false;
            libErr = String.valueOf(t);
        }
    }

    /** 原生库在不在。界面用它决定要不要显示「这台设备用不了本地转写」。 */
    public static boolean available() {
        return libOk;
    }

    /** 加载失败的原话，给界面显示。 */
    public static String unavailableReason() {
        return libErr == null ? "" : libErr;
    }

    private long handle = 0;
    private int threads = 4;
    private String lastError = "";

    public synchronized boolean load(String path, int nThreads) {
        unload();
        lastError = "";
        if (!libOk) {
            lastError = "本地转写原生库没加载成功：" + libErr;
            return false;
        }
        if (path == null || path.length() == 0) {
            lastError = "没有选语音模型";
            return false;
        }
        if (!new java.io.File(path).exists()) {
            lastError = "语音模型文件不存在：" + path;
            return false;
        }
        // 线程上限交给设置和机器：以前写死 16，24 核的机器也只能用 16 条；
        // 现在只做一个防止误填的宽上限（64），实际条数以设置为准。
        int cap = Math.max(8, Math.min(64, Runtime.getRuntime().availableProcessors() * 2));
        threads = Math.max(1, Math.min(cap, nThreads > 0 ? nThreads : cap / 2));
        handle = nLoad(path, threads);
        if (handle == 0) {
            lastError = nLastError();
            if (lastError == null || lastError.length() == 0) lastError = "语音模型加载失败";
            return false;
        }
        return true;
    }

    public synchronized boolean isLoaded() {
        return handle != 0;
    }

    public synchronized String info() {
        return handle == 0 ? "" : nInfo(handle);
    }

    public synchronized int threads() {
        return threads;
    }

    /** pcm 必须是 16kHz 单声道。translate=true 时输出英文。 */
    public synchronized String transcribe(float[] pcm, String lang, boolean translate, int processors) {
        if (!libOk) {
            lastError = "本地转写原生库没加载成功：" + libErr;
            return "";
        }
        if (handle == 0) {
            lastError = "语音模型还没加载";
            return "";
        }
        String r = nTranscribe(handle, pcm, lang == null ? "" : lang, threads, translate,
                Math.max(1, processors));
        if (r == null) r = "";
        if (r.length() == 0) {
            String e = nLastError();
            if (e != null && e.length() > 0) lastError = e;
        }
        return r;
    }

    public synchronized void unload() {
        if (handle != 0) {
            nFree(handle);
            handle = 0;
        }
    }

    public synchronized String lastError() {
        return lastError == null ? "" : lastError;
    }

    public static String version() {
        if (!libOk) return "未加载（" + libErr + "）";
        return nVersion();
    }

    private static native String nVersion();

    private static native String nLastError();

    private static native long nLoad(String path, int nThreads);

    private static native String nInfo(long h);

    private static native String nTranscribe(long h, float[] pcm, String lang, int nThreads,
                                             boolean translate, int processors);

    private static native void nFree(long h);
}
