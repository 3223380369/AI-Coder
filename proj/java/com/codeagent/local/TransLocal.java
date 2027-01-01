package com.codeagent.local;

import android.content.Context;

import java.io.File;

/**
 * 本地翻译（独立槽位）。
 *
 * <p>以前「翻译」只是主模型上的一个用法：想换翻译模型，只能把主模型换掉，
 * 于是中文对话的主模型被迫兼做翻译，翻译专用的小模型（0.5B~1B）根本没有位置可放。
 * 现在翻译有自己的槽位（{@link Prefs#K_TRANSLATE_MODEL}）：</p>
 *
 * <ul>
 *   <li>槽位空着 → 翻译照旧借用主模型，一次不多占内存（老行为不变）；</li>
 *   <li>槽位绑了小模型 → 只在「输入框点译」这条链路上加载它，译完立刻释放，
 *       不顶替主模型、不常驻内存，来回译不会把对话挤掉。</li>
 * </ul>
 *
 * <p>状态文案全部按真实文件与内存现算，不写死「已就绪」这类话。</p>
 */
public final class TransLocal {

    private static LlmEngine eng;
    private static String loadedPath = "";
    /**
     * 临时加载大权重的互斥锁（翻译、OCR 共用）。
     * 这几个槽位都是「装进来 → 跑一次 → 立刻释放」，同时进来会互相抢内存，
     * 还会把 {@link ModelProfile} 的结构快照互相覆盖，所以排队执行。
     */
    static final Object LOCK = new Object();

    /** 当前挂着的那份结构快照（{@link #snapshotSave()} 存，{@link #snapshotRestore()} 还）。 */
    private static Snap pendingSnap;

    /**
     * 存一份当前 {@link ModelProfile}：临时加载别的模型之前调用。
     * 给 {@link OcrLocal} 这类「借用引擎跑一次就走」的槽位共用，免得每个类各抄一份。
     */
    static void snapshotSave() {
        pendingSnap = Snap.take();
    }

    /** 把 {@link #snapshotSave()} 存下的结构原样还回去（没存过就什么都不做）。 */
    static void snapshotRestore() {
        Snap s = pendingSnap;
        pendingSnap = null;
        if (s != null) s.restore();
    }

    private TransLocal() {
    }

    /** 绑定的翻译模型文件；没绑、绑了但文件不在，都返回 null（调用方回退主模型）。 */
    public static File model(Prefs p) {
        if (p == null) return null;
        String s = p.translateModel();
        if (s == null || s.length() == 0) return null;
        File f = new File(s);
        return f.isFile() ? f : null;
    }

    /** 有没有可用的独立翻译模型；false 表示翻译会走主模型。 */
    public static boolean available(Prefs p) {
        return model(p) != null;
    }

    /**
     * 设置页与能力卡共用的一句话：真实状态 + 真实体积。
     * 三种情况分别说清（没绑 / 绑了但文件没了 / 绑好了），不写死「已就绪」。
     */
    public static String status(Prefs p) {
        File f = model(p);
        if (f != null) {
            return "已绑定 · " + f.getName() + "（" + Util.humanSize(f.length()) + "）"
                    + " · 只给输入框「译」用，译完即释放，不顶替主模型";
        }
        String raw = p == null ? "" : p.str(Prefs.K_TRANSLATE_MODEL, "");
        if (raw != null && raw.trim().length() > 0) {
            String abs = raw.trim();
            // 读不到 ≠ 文件没了：Android 11+ 没给「所有文件访问权限」时，公共目录下的文件
            // 连 exists() 都是 false。这时候说「文件不见了」会让用户白找一通。
            boolean canPub = true;
            try {
                android.content.Context c = App.ctx();
                if (c != null) canPub = ModelDir.canUseDl(c);
            } catch (Throwable ignored) {
            }
            if (!canPub && abs.startsWith("/storage")) {
                return "文件暂时读不到（缺「所有文件访问权限」，不是文件丢了）：" + abs
                        + " · 去「模型文件管理」顶部授权，期间翻译走主模型";
            }
            return "绑定的文件已经不在了（" + abs + "）· 现在翻译回退主模型，重新选一个或清空即可";
        }
        return "没单独指定 · 翻译借用主模型（不额外占内存；想让翻译更快、更省主模型上下文，就绑一个小模型）";
    }

    /**
     * 用专用模型翻一段话。必须在后台线程调用，方法等到出完或超时才返回。
     *
     * @return 译文；空串表示没做成，原因在 {@link #lastError()}
     * @throws IllegalStateException 没有绑定独立翻译模型时抛出（调用方应回退主模型）
     */
    public static String translate(Context c, Prefs p, String text, boolean toEn) throws Exception {
        File f = model(p);
        if (f == null) throw new IllegalStateException("没有独立的翻译模型");
        if (text == null || text.trim().length() == 0) {
            lastError = "要翻译的内容是空的";
            return "";
        }
        String t = text.trim();
        synchronized (LOCK) {
            Snap snap = Snap.take();
            try {
                return translate0(c, f, t, toEn);
            } finally {
                snap.restore();
            }
        }
    }

    private static String translate0(Context c, File f, String t, boolean toEn) {
        {
            lastError = "";
            if (eng == null) eng = new LlmEngine();
            if (!LlmEngine.NATIVE_OK) {
                lastError = "原生推理库没加载，翻译用不了";
                return "";
            }
            // 换了文件必须重载，否则手里还攥着上一份模型的句柄
            if (eng.isLoaded() && !f.getAbsolutePath().equals(loadedPath)) {
                eng.unload();
                loadedPath = "";
            }
            int ctx = t.length() > 1500 ? 4096 : 2048;
            int threads = 2;
            try {
                DeviceProfile dp = new DeviceProfile(c);
                threads = Math.max(2, Math.min(6, dp.cores / 2));
            } catch (Throwable ignored) {
            }
            long t0 = System.currentTimeMillis();
            if (!eng.isLoaded()) {
                if (!eng.load(f.getAbsolutePath(), ctx, threads)) {
                    lastError = "翻译模型加载失败：" + eng.getLastError();
                    return "";
                }
                loadedPath = f.getAbsolutePath();
                // 翻译模型用完就卸，但装进来的那一刻确实占过内存；台账只记主模型的话，
                // 设置页算出来的「可用内存」会比实际乐观，翻译时就容易撞内存不够。
                try {
                    Prefs px = new Prefs(c);
                    DeviceProfile dv = new DeviceProfile(c);
                    MemLedger.rememberSuccess(px, GgufMeta.read(f.getAbsolutePath()),
                            f.getName() + "（翻译模型）", ctx, threads, dv.availMb);
                } catch (Throwable ignored) {
                }
                App.append("debug_pipeline.txt", "[翻译] 加载 " + f.getName() + " 用了 "
                        + (System.currentTimeMillis() - t0) + "ms（ctx " + ctx + " · " + threads + " 线程）");
            }
            String sys = "你是翻译器。只输出译文，不解释、不加引号、不保留原文，换行照旧。";
            String ask = "把下面这段文字翻译成" + (toEn ? "英文" : "简体中文") + "：\n" + t;
            String prompt = eng.formatChat(new String[]{"system", "user"},
                    new String[]{sys, ask}, true);
            if (prompt == null || prompt.trim().length() == 0) {
                // 模型没自带对话模板时退化成纯文本指令，比直接失败有用
                prompt = sys + "\n" + ask;
            }
            int maxTok = Math.min(2048, Math.max(128, t.length() * 2 + 64));
            long cap = Math.max(90000L, (long) maxTok * 500L);
            String out = "";
            try {
                eng.start(prompt, maxTok, 0.2f, 0.9f, 20, 1.05f, 0);
                long t1 = System.currentTimeMillis();
                while (eng.isRunning()) {
                    String snap = eng.poll();
                    if (snap != null && snap.length() > 0) out = snap;
                    if (System.currentTimeMillis() - t1 > cap) {
                        eng.cancel();
                        lastError = "翻译超时（" + (cap / 1000) + " 秒），可以缩短文本再试";
                        break;
                    }
                    try {
                        Thread.sleep(80);
                    } catch (InterruptedException e) {
                        break;
                    }
                }
                String tail = eng.poll();
                if (tail != null && tail.length() > 0) out = tail;
            } catch (Throwable e) {
                lastError = String.valueOf(e.getMessage());
            }
            String r = stripThink(out).trim();
            if (r.length() == 0 && lastError.length() == 0) {
                lastError = eng.getLastError().length() > 0 ? eng.getLastError() : "模型没有输出";
            }
            // 译完立刻释放：翻译模型不该常驻，否则和主模型一起把可用内存吃光
            try {
                if (eng.isLoaded() && !eng.isRunning()) {
                    eng.unload();
                    loadedPath = "";
                }
            } catch (Throwable ignored) {
            }
            App.append("debug_pipeline.txt", "[翻译] " + f.getName() + " · 原文 " + t.length()
                    + " 字 → 译文 " + r.length() + " 字 · " + (System.currentTimeMillis() - t0) + "ms"
                    + (lastError.length() > 0 ? " · 错误：" + lastError : ""));
            return r;
        }
    }

    private static volatile String lastError = "";

    /** 上一次翻译没做成的真实原因。 */
    public static String lastError() {
        return lastError == null ? "" : lastError;
    }

    /**
     * 翻译模型加载时，{@link ModelProfile} 这份「当前模型结构」会被改写成翻译模型的结构。
     * 那份结构是给主模型算 KV 预算、评估页打星的，被翻译模型覆盖后主模型的上下文估算就全错了
     * （同一份文件被两次加载、路径比对又不匹配时会退化成按坏数据算）。
     * 所以译前存一份、译完原样还回去。
     */
    private static final class Snap {
        boolean known;
        int layers, kvHeads, headDim, kLen, vLen, nHead, embd, ctxTrain, templateChars;
        long sizeBytes, params;
        String path, templateKind;
        boolean multimodal;
        GgufMeta plan;

        static Snap take() {
            Snap s = new Snap();
            s.known = ModelProfile.known;
            s.layers = ModelProfile.layers;
            s.kvHeads = ModelProfile.kvHeads;
            s.headDim = ModelProfile.headDim;
            s.kLen = ModelProfile.kLen;
            s.vLen = ModelProfile.vLen;
            s.nHead = ModelProfile.nHead;
            s.embd = ModelProfile.embd;
            s.ctxTrain = ModelProfile.ctxTrain;
            s.templateChars = ModelProfile.templateChars;
            s.sizeBytes = ModelProfile.sizeBytes;
            s.params = ModelProfile.params;
            s.path = ModelProfile.path;
            s.templateKind = ModelProfile.templateKind;
            s.multimodal = ModelProfile.multimodal;
            s.plan = ModelProfile.plan();
            return s;
        }

        void restore() {
            ModelProfile.known = known;
            ModelProfile.layers = layers;
            ModelProfile.kvHeads = kvHeads;
            ModelProfile.headDim = headDim;
            ModelProfile.kLen = kLen;
            ModelProfile.vLen = vLen;
            ModelProfile.nHead = nHead;
            ModelProfile.embd = embd;
            ModelProfile.ctxTrain = ctxTrain;
            ModelProfile.templateChars = templateChars;
            ModelProfile.sizeBytes = sizeBytes;
            ModelProfile.params = params;
            ModelProfile.path = path;
            ModelProfile.templateKind = templateKind;
            ModelProfile.multimodal = multimodal;
            ModelProfile.attachPlan(plan);
        }
    }

    /** 去掉 think 段：小模型有时会先吐一段思考再给译文，译文里不该带它。 */
    private static String stripThink(String s) {
        if (s == null) return "";
        String r = s;
        int a = r.indexOf("思考");
        int b = r.indexOf("<｜end▁of▁thinking｜>");
        if (b >= 0) r = r.substring(b + 8);
        if (a >= 0 && a < 40 && r.indexOf("\n\n") > 0) r = r.substring(r.indexOf("\n\n") + 2);
        return r;
    }
}
