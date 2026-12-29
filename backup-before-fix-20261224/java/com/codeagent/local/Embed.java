package com.codeagent.local;

import java.io.File;
import java.util.LinkedHashMap;
import java.util.Map;

/**
 * 真正的向量语义（embedding）：用 llama.cpp 加载一个小型 bge 向量模型，
 * 输出余弦相似度。放在这里做「语义重排 + 语义去重」，解决「同一段意思换个说法就重复入包」和
 * 「答案段落字面不含关键词、但语义相关却被丢掉」这两个问题。
 *
 * 没有向量模型时不装死：ready() 返回 false，调用方自动退回原来的字面打分，不做任何硬编码假设。
 */
public final class Embed {

    /** 向量模型可能的文件名特征（用户把 gguf 丢进 models 目录即可，不用改代码）。 */
    private static final String[] NAME_HINTS = {"embed", "bge", "gte", "m3e", "text2vec"};

    private static boolean tried = false;
    private static long handle = 0L;
    private static boolean ready = false;
    private static int dim = 0;
    private static String status = "未初始化";

    // 段落向量缓存：同一段只算一次，避免重复推理拖慢研究流程
    private static final LinkedHashMap<String, float[]> cache =
            new LinkedHashMap<String, float[]>(64, 0.75f, true) {
                @Override
                protected boolean removeEldestEntry(Map.Entry<String, float[]> e) {
                    return size() > 160;
                }
            };

    private Embed() {
    }

    public static synchronized boolean ready() {
        if (!tried) init();
        return ready;
    }

    public static synchronized int dim() {
        return dim;
    }

    public static synchronized String status() {
        return status;
    }

    /** 找向量模型并加载；任何失败都不抛出去，只改 status 文案。 */
    private static void init() {
        tried = true;
        if (!LlmEngine.NATIVE_OK) {
            status = "原生库未加载，无法使用向量模型";
            return;
        }
        String path = pickModel();
        if (path == null) {
            status = "没有找到向量模型（把 bge-small-zh 的 gguf 放进 models 目录即可启用语义重排）";
            return;
        }
        // 内存兜底：可用内存不够时宁可不做语义重排，也不能把正在推理的生成模型挤到崩溃。
        // 阈值按「模型体积 + 数百 MB 余量」动态算，不写死一个机型数字。
        long needMb = new File(path).length() / (1024 * 1024) + 180;
        android.content.Context c0 = App.ctx();
        if (c0 != null) {
            DeviceProfile dp = new DeviceProfile(c0);
            if (dp.availMb > 0 && dp.availMb < needMb) {
                status = "可用内存 " + dp.availMb + "MB < 需要的 " + needMb
                        + "MB，暂不加载向量模型（可先关掉对话再研究）";
                return;
            }
        }
        try {
            int th = 4;
            android.content.Context c = App.ctx();
            if (c != null) th = Math.max(2, new Prefs(c).i(Prefs.K_THREADS, 6));
            handle = LlmEngine.nLoadEmbed(path, 512, th);
            if (handle == 0L) {
                status = "向量模型加载失败（" + new File(path).getName() + "）";
                return;
            }
            float[] probe = null;
            try {
                probe = LlmEngine.nEmbed(handle, "测试");
            } catch (Throwable ignored) {
            }
            if (probe == null || probe.length == 0) {
                LlmEngine.nFreeEmbed(handle);
                handle = 0L;
                status = "向量模型能加载但算不出向量（" + new File(path).getName() + "）";
                return;
            }
            dim = probe.length;
            ready = true;
            status = "向量模型已就绪：" + new File(path).getName() + "（" + dim + " 维）";
            App.append("debug_pipeline.txt", "[向量] 加载 " + new File(path).getName() + " 维度 " + dim);
        } catch (Throwable t) {
            status = "向量模型异常：" + t;
        }
    }

    /** 在 models 目录里按文件名特征挑一个向量模型；优先小的 q8/q4，省内存。 */
    private static String pickModel() {
        File dir = new File(App.dir(), "models");
        File[] fs = dir.listFiles();
        if (fs == null) return null;
        String best = null;
        long bestSize = Long.MAX_VALUE;
        for (File f : fs) {
            if (f == null || !f.isFile()) continue;
            String n = f.getName().toLowerCase(java.util.Locale.US);
            if (!n.endsWith(".gguf")) continue;
            boolean hit = false;
            for (String h : NAME_HINTS) {
                if (n.contains(h)) {
                    hit = true;
                    break;
                }
            }
            if (!hit) continue;
            if (f.length() < bestSize) {
                bestSize = f.length();
                best = f.getAbsolutePath();
            }
        }
        return best;
    }

    /**
     * 算向量会碰原生句柄：同一个句柄不允许多线程同时进。
     * 研究流程是并行抓页的，几个线程一起调就会在原生层打架（结果错乱甚至直接崩），
     * 所以这里单独上一把锁，只串行化真正的那一次推理，缓存查询仍然并行。
     */
    private static final Object inferLock = new Object();

    /** 单段文本 → 单位向量；失败返回 null，调用方跳过语义步骤。 */
    public static float[] vec(String text) {
        if (!ready() || text == null) return null;
        String key = text.length() > 1200 ? text.substring(0, 1200) : text;
        synchronized (cache) {
            float[] c = cache.get(key);
            if (c != null) return c;
        }
        float[] v = null;
        synchronized (inferLock) {
            if (handle == 0L) return null;
            try {
                v = LlmEngine.nEmbed(handle, key);
            } catch (Throwable ignored) {
            }
        }
        if (v == null || v.length == 0) return null;
        double sum = 0;
        for (float x : v) sum += (double) x * x;
        double norm = Math.sqrt(sum);
        if (norm > 1e-9) {
            for (int i = 0; i < v.length; i++) v[i] = (float) (v[i] / norm);
        }
        synchronized (cache) {
            cache.put(key, v);
        }
        return v;
    }

    /** 余弦相似度（向量已归一化，直接点积）。 */
    public static double cos(float[] a, float[] b) {
        if (a == null || b == null || a.length != b.length) return 0;
        double s = 0;
        for (int i = 0; i < a.length; i++) s += (double) a[i] * b[i];
        return s;
    }

    public static synchronized void release() {
        // 释放必须和推理抢同一把锁：不然这边刚把句柄还给原生库，
        // 那边另一个线程还拿着旧句柄在算向量，等于访问已经不在的东西。
        synchronized (inferLock) {
            if (handle != 0L) {
                try {
                    LlmEngine.nFreeEmbed(handle);
                } catch (Throwable ignored) {
                }
                handle = 0L;
            }
        }
        ready = false;
        tried = false;
        synchronized (cache) {
            cache.clear();
        }
    }
}
