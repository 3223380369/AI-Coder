# -*- coding: utf-8 -*-
import io, sys, os
BASE = r'D:\codeagent\proj\java\com\codeagent\local'
def load(n):
    with io.open(os.path.join(BASE, n), 'r', encoding='utf-8') as f:
        return f.read()
def save(n, s):
    with io.open(os.path.join(BASE, n), 'w', encoding='utf-8', newline='') as f:
        f.write(s)
def rep(s, old, new, tag):
    c = s.count(old)
    if c != 1:
        print('FAIL[%s] count=%d' % (tag, c)); sys.exit(1)
    print('OK  [%s]' % tag)
    return s.replace(old, new)

# ---------- 28. 沙箱超时强制终止 ----------
s = load('Sandbox.java')
s = rep(s,
'''            if (code == -1 && System.currentTimeMillis() >= end) {
                p.destroy();
                out = "[超时 " + timeoutMs + "ms]";
            }''',
'''            if (code == -1 && System.currentTimeMillis() >= end) {
                // proot 会再拉起一层子进程，普通终止信号只杀到外层，真正的活儿还在跑。
                p.destroy();
                p.destroyForcibly();
                out = "[超时 " + timeoutMs + "ms]";
            }''', 'sandbox-timeout-kill')
s = rep(s,
'''            if (p != null) {
                try {
                    p.destroy();
                } catch (Throwable ignored) {
                }
            }''',
'''            if (p != null) {
                try {
                    p.destroy();
                    p.destroyForcibly();
                } catch (Throwable ignored) {
                }
            }''', 'sandbox-finally-kill')
save('Sandbox.java', s)

# ---------- 29. 原生语音库缺失不许把界面带崩 ----------
s = load('WhisperEngine.java')
s = rep(s,
'''    static {
        System.loadLibrary("whisperjni");
    }

    private long handle = 0;
    private int threads = 4;
    private String lastError = "";

    public synchronized boolean load(String path, int nThreads) {
        unload();
        lastError = "";''',
'''    /** 原生库加载失败不抛出去：主界面一 new 这个类就会触发静态块，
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
        }''', 'whisper-guard')
s = rep(s,
'''    public synchronized String transcribe(float[] pcm, String lang, boolean translate, int processors) {
        if (handle == 0) {''',
'''    public synchronized String transcribe(float[] pcm, String lang, boolean translate, int processors) {
        if (!libOk) {
            lastError = "本地转写原生库没加载成功：" + libErr;
            return "";
        }
        if (handle == 0) {''', 'whisper-transcribe-guard')
s = rep(s,
'''    public static String version() {
        return nVersion();''',
'''    public static String version() {
        if (!libOk) return "未加载（" + libErr + "）";
        return nVersion();''', 'whisper-version-guard')
save('WhisperEngine.java', s)

# ---------- 30. 通知时间格式不能共用同一个实例 ----------
s = load('NotifyWatcher.java')
s = rep(s,
'''    private final SimpleDateFormat fmt = new SimpleDateFormat("MM-dd HH:mm", Locale.CHINA);''',
'''    // 不能做成实例字段共用：onNotificationPosted 会在多个 binder 线程上被回调，
    // SimpleDateFormat 不是线程安全的，共用会出现时间串成乱码甚至抛异常。
    private static String nowStamp() {
        return new SimpleDateFormat("MM-dd HH:mm", Locale.CHINA).format(new Date());
    }''', 'notify-fmt')
s = rep(s, 'String line = fmt.format(new Date()) + "\\t" + label(pkg) + "\\t"',
        'String line = nowStamp() + "\\t" + label(pkg) + "\\t"', 'notify-fmt-use')
save('NotifyWatcher.java', s)
print('done-part8')
