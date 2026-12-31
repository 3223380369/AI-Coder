package com.codeagent.local;

import org.mozilla.javascript.Callable;
import org.mozilla.javascript.Context;
import org.mozilla.javascript.ContextAction;
import org.mozilla.javascript.ContextFactory;
import org.mozilla.javascript.ScriptRuntime;
import org.mozilla.javascript.Scriptable;
import org.mozilla.javascript.ScriptableObject;
import org.mozilla.javascript.Undefined;

import java.io.BufferedReader;
import java.io.File;
import java.io.InputStreamReader;
import java.io.OutputStreamWriter;
import java.util.Locale;

/**
 * 端侧代码执行器：JS 走内置 Rhino 引擎，Shell/Python 走 /system/bin/sh 子进程。
 * 全部限制在应用自己的工作区目录内，输出统一捕获后回喂给模型自检。
 */
public class CodeRunner {

    public static class Result {
        public boolean ok;
        public String output = "";
    }

    private final Workspace ws;
    private final Sandbox sandbox;
    /** 由 Tuning 下发：跑代码的超时与输出上限，随机器性能自动放宽。 */
    private int timeoutMs = 45000;
    private int outputCap = 20000;

    public CodeRunner(android.content.Context ctx, Workspace ws) {
        this.ws = ws;
        this.sandbox = new Sandbox(ctx);
    }

    public void setTimeout(int ms, int outCap) {
        timeoutMs = Math.max(5000, ms);
        outputCap = Math.max(2000, outCap);
    }

    public int timeoutMs() {
        return timeoutMs;
    }

    public Sandbox sandbox() {
        return sandbox;
    }

    /** target 可以是文件名（app.js / run.sh），也可以直接写语言名 js / sh。 */
    public Result run(String target, String inlineCode) {
        String name = target == null ? "" : target.trim();
        String ext = "";
        int dot = name.lastIndexOf('.');
        if (dot >= 0) ext = name.substring(dot + 1).toLowerCase(Locale.US);

        String code = inlineCode;
        // 代码块优先于文件：inline 为真说明这次要给的是回复里那段代码，不是工作区里的同名文件
        boolean inline = code != null && code.trim().length() > 0;
        if (!inline) {
            File f = ws.resolve(name);
            if (f != null && f.isFile()) code = Util.readText(f);
        }
        if (code == null || code.trim().length() == 0) {
            Result r = new Result();
            r.ok = false;
            r.output = "（没有可执行的代码：既没有 " + name + " 文件，也没有代码块）";
            return r;
        }

        if (ext.equals("js") || ext.equals("mjs") || ext.equals("cjs")
                || name.equalsIgnoreCase("js") || name.equalsIgnoreCase("javascript")) {
            // 先试真正的 Node：能跑 require/fs/fetch，比内置 Rhino 强得多。
            // 沙箱里没有 node 时就按需装一次（走 rootfs 里的 Alpine 镜像，不用用户动手）。
            // 代码块必须先落地：以前 inline 时仍按文件名去跑 Node，等于执行磁盘上的旧文件，
            // 用户贴了新代码却看到旧结果。
            String jsTarget = name.length() == 0 ? "snippet.js" : name;
            if (inline) {
                File tf = ws.resolve("_run_inline.js");
                if (tf != null && Util.writeText(tf, code)) jsTarget = "_run_inline.js";
            }
            Result node = runNode(jsTarget);
            if (node != null) return node;
            Result rh = runJs(code, jsTarget);
            rh.output = rh.output + "\n（这次用的是内置 JS 引擎，不支持 require/fetch；"
                    + "联网装好 Node 后同样的文件会自动改用真 Node 跑。）";
            return rh;
        }
        if (ext.equals("html") || ext.equals("htm")) {
            Result r = new Result();
            // 真的在内置浏览器里把这个文件跑一遍（脚本会执行），跑不通就如实报错
            File page = ws.resolve(name);
            MainActivity act = MainActivity.cur;
            if (act == null) {
                r.ok = false;
                r.output = "网页没渲染：界面还没起来（应用在后台或刚启动）。文件本身已保存：" + name
                        + "，回到主页再看一次即可预览。";
                return r;
            }
            com.codeagent.local.tool.WebRender.Result wr =
                    com.codeagent.local.tool.WebRender.runFile(act, page, false, timeoutMs);
            r.ok = wr.error == null;
            if (wr.error != null) {
                r.output = "网页渲染失败：" + wr.error + "（文件本身已保存：" + name + "）";
            } else {
                String head = wr.text == null ? "" : wr.text.trim();
                if (head.length() > 120) head = head.substring(0, 120) + "…";
                r.output = "网页已在内置浏览器里真实跑通：正文 " + wr.chars + " 字"
                        + (head.length() > 0 ? "，开头是：" + head : "（页面没有文字，可能全是画布或图片）");
            }
            return r;
        }
        if (ext.equals("c")) {
            // 代码块优先真的落地成文件再编译。以前 inline 的 C 代码被整个丢掉，
            // 结果去编译工作区里一个不存在的同名文件，等于「贴代码让它跑 C」永远失败。
            String cTarget = name;
            if (inline) {
                File tf = ws.resolve("_run_inline.c");
                if (tf == null || !Util.writeText(tf, code)) {
                    Result rc = new Result();
                    rc.ok = false;
                    rc.output = "（这段 C 代码写不进工作区，没法编译）";
                    return rc;
                }
                cTarget = "_run_inline.c";
            }
            return runC(cTarget);
        }
        boolean isPy = ext.equals("py") || name.equalsIgnoreCase("py")
                || name.equalsIgnoreCase("python") || name.equalsIgnoreCase("python3");
        if (isPy) {
            // 只写了「py」或者给的是代码块时，工作区里根本没有这个文件。
            // 原来的写法直接把名字拼给 python3，代码块等于被丢掉，跑的是一个不存在的文件。
            String pyTarget = name;
            boolean fileReady = false;
            if (!inline && name.indexOf('.') >= 0) {
                File nf = ws.resolve(name);
                fileReady = nf != null && nf.isFile();
            }
            if (!fileReady) {
                File tf = ws.resolve("_run_inline.py");
                if (tf == null || !Util.writeText(tf, code)) {
                    Result r = new Result();
                    r.ok = false;
                    r.output = "（内联代码写不进工作区，没法执行）";
                    return r;
                }
                pyTarget = "_run_inline.py";
            }
            Result r = runShell("python3 " + shellQuote(pyTarget), timeoutMs);
            if (!r.ok && !sandbox.isReady()) {
                // 沙箱根本没起来（比如模拟器架构不对）时，别再劝用户「联网装 Python」——
                // 装了也用不上，只会让人以为是自己没装好。
                r.output = r.output + "\n真实原因：" + sandbox.state();
            } else if (!r.ok && r.output.indexOf("not found") >= 0) {
                String how = "ubuntu".equals(sandbox.activeBase())
                        ? "<<RUN: apt-get install -y python3>>（完整底座，走 apt，约 50MB）"
                        : "<<RUN: apk add python3>>（精简底座，走 apk，约 50MB）";
                r.output = r.output + "\n提示：沙箱里还没装 Python。发送 " + how + " 可以联网安装。";
            }
            // 原生库和这台机器的架构不匹配（比如 APK 里没有当前 ABI 的那套 proot）时，
            // 动态链接器只会甩一句 “libtalloc.so not found”，看着像装包问题。这里把真实原因说清楚。
            if (!r.ok && (r.output.contains("CANNOT LINK EXECUTABLE") || r.output.contains("libtalloc"))) {
                r.output = r.output + "\n真实原因：" + sandbox.state()
                        + "\n这台机器上可以先用内置 JavaScript 引擎跑脚本。";
            }
            return r;
        }
        return runShell(code, timeoutMs);
    }

    /** 真 Node 运行；装不上或没环境时返回 null，让调用方退回内置引擎。 */
    private Result runNode(String name) {
        try {
            if (name.length() == 0 || !name.contains(".")) return null;
            if (!sandbox.ensure()) return null;
            if (!sandbox.has("node")) {
                App.append("debug_env.txt", "[node] 未安装，按需装 nodejs");
                if (!sandbox.install("nodejs", "node")) return null;
            }
            Result r = runShell("node " + shellQuote(name), timeoutMs);
            r.output = r.output + "\n[运行时] Node（沙箱）";
            return r;
        } catch (Throwable t) {
            App.append("debug_env.txt", "[node] 异常 " + t);
            return null;
        }
    }

    /** C：按需装 gcc + musl-dev，编译后再运行；编译失败直接把错误回喂给模型。 */
    private Result runC(String name) {
        if (!sandbox.ensure()) {
            Result r = new Result();
            r.ok = false;
            r.output = "（Linux 沙箱没起来，无法编译 C）\n" + sandbox.state();
            return r;
        }
        if (!sandbox.has("gcc")) {
            App.append("debug_env.txt", "[gcc] 未安装，按需装 gcc musl-dev");
            if (!sandbox.install("gcc musl-dev", "gcc")) {
                Result r = new Result();
                r.ok = false;
                r.output = "（需要联网安装 gcc 才能编译 C：apk add gcc musl-dev）";
                return r;
            }
        }
        Result r = runShell("gcc -O2 -o /tmp/a.out " + shellQuote(name)
                + " && /tmp/a.out", timeoutMs);
        r.output = r.output + "\n[运行时] gcc 编译 → /tmp/a.out";
        return r;
    }

    // ------------------------------------------------------------------ JS

    // Rhino 是纯 Java 的老库：回调参数用的是裸类型 ContextAction，泛型信息它自己就没有。
    // 这里不是我们的类型错误、也改不动第三方 jar，只在这一处压掉 rawtypes/unchecked 两条告警；
    // 其它地方不允许出现 @SuppressWarnings，否则真隐患会被一起盖住。
    @SuppressWarnings({"rawtypes", "unchecked"})
    private Result runJs(final String code, final String filename) {
        final Result r = new Result();
        final StringBuilder sb = new StringBuilder();
        // 以前这里还压了一道 60 秒死上限，用户在设置里填的更长也白填。
        // 超时该由设置决定，这里就用传进来的值。
        final long deadline = System.currentTimeMillis() + timeoutMs;

        ContextFactory factory = new ContextFactory() {
            @Override
            protected void observeInstructionCount(Context cx, int instructionCount) {
                if (System.currentTimeMillis() > deadline) {
                    throw new RuntimeException("脚本执行超时，已中止");
                }
            }

            @Override
            protected Context makeContext() {
                Context c = super.makeContext();
                c.setInstructionObserverThreshold(20000);
                return c;
            }
        };

        try {
            factory.call(new ContextAction() {
                @Override
                public Object run(Context cx) {
                    cx.setOptimizationLevel(-1);
                    cx.setLanguageVersion(Context.VERSION_ES6);
                    ScriptableObject scope = cx.initSafeStandardObjects();
                    Scriptable console = cx.newObject(scope);
                    ScriptableObject.putProperty(console, "log", new Callable() {
                        @Override
                        public Object call(Context c, Scriptable s, Scriptable t, Object[] args) {
                            for (int i = 0; i < args.length; i++) {
                                if (i > 0) sb.append(' ');
                                sb.append(ScriptRuntime.toString(args[i]));
                            }
                            sb.append('\n');
                            return Undefined.instance;
                        }
                    });
                    ScriptableObject.putProperty(scope, "console", console);
                    Object ret = cx.evaluateString(scope, code, filename, 1, null);
                    if (ret != null && ret != Undefined.instance) {
                        sb.append("[返回值] ").append(ScriptRuntime.toString(ret)).append('\n');
                    }
                    return null;
                }
            });
            r.ok = true;
        } catch (Throwable t) {
            r.ok = false;
            sb.append("运行出错：").append(t.getMessage() == null ? t.toString() : t.getMessage()).append('\n');
        }
        r.output = sb.length() == 0 ? "（没有输出）" : sb.toString();
        return r;
    }

    // --------------------------------------------------------------- shell

    /**
     * 底座不同，装包命令也不同：精简底座是 Alpine（apk），完整底座是 Ubuntu（apt）。
     * 用户和模型都习惯写 `apk add python3`，在 Ubuntu 底座里会直接 "apk: not found"，
     * 看起来就像"装不了 python3"。这里把命令翻译成当前底座真正认的那一套。
     */
    private String adaptPkgCmd(String cmd) {
        if (cmd == null) return null;
        String t = cmd.trim();
        boolean ubuntu = "ubuntu".equals(sandbox.activeBase());
        if (ubuntu && t.startsWith("apk add")) {
            String rest = t.substring("apk add".length()).replace("--no-cache", "").trim();
            return "export DEBIAN_FRONTEND=noninteractive; apt-get update > /tmp/apk_install.log 2>&1; "
                    + "apt-get install -y --no-install-recommends " + rest;
        }
        if (!ubuntu && (t.startsWith("apt-get install") || t.startsWith("apt install"))) {
            String rest = t.replaceFirst("apt(-get)?\\s+install", "").replace("-y", "")
                    .replace("--no-install-recommends", "").trim();
            return "apk add --no-cache " + rest;
        }
        return cmd;
    }

    private Result runShell(String cmd, int timeoutMs) {        Result r = new Result();
        final StringBuilder sb = new StringBuilder();
        Process p = null;
        boolean inSandbox = false;
        try {
            // 优先跑在自带的 Alpine 沙箱里；环境没准备好时才退回系统 sh。
            inSandbox = sandbox.ensure();
            if (inSandbox) cmd = adaptPkgCmd(cmd);
            ProcessBuilder pb;
            if (inSandbox) {
                pb = sandbox.newShell(cmd);
            } else {
                // 沙箱没起来时的退路：别把 /system/bin/sh 写死（有些 ROM 路径不同、
                // 装到 x86 模拟器或容器里根本没这个文件），按顺序找一个真能执行的 sh。
                String sh = null;
                String[] cands = {"/system/bin/sh", "/bin/sh", "/usr/bin/sh"};
                for (String c : cands) {
                    File f = new File(c);
                    if (f.isFile() && f.canExecute()) {
                        sh = c;
                        break;
                    }
                }
                pb = (sh != null)
                        ? new ProcessBuilder(sh, "-c", cmd)
                        : new ProcessBuilder("sh", "-c", cmd);
                pb.directory(ws.dir());
                pb.redirectErrorStream(true);
                App.append("debug_pipeline.txt", "[执行器] 沙箱未就绪，退回系统 shell：" + (sh == null ? "PATH 里的 sh" : sh));
            }
            p = pb.start();
            try {
                OutputStreamWriter w = new OutputStreamWriter(p.getOutputStream());
                w.close();
            } catch (Exception ignored) {
            }
            final Process fp = p;
            final boolean[] cut = new boolean[]{false};
            Thread reader = new Thread(new Runnable() {
                @Override
                public void run() {
                    try {
                        BufferedReader br = new BufferedReader(new InputStreamReader(fp.getInputStream()));
                        String line;
                        while ((line = br.readLine()) != null) {
                            synchronized (sb) {
                                if (sb.length() < outputCap) sb.append(line).append('\n');
                                else cut[0] = true;
                            }
                        }
                    } catch (Exception ignored) {
                    }
                }
            });
            reader.setDaemon(true);
            reader.start();

            long end = System.currentTimeMillis() + timeoutMs;
            int code = -1;
            boolean finished = false;
            while (System.currentTimeMillis() < end) {
                try {
                    code = p.exitValue();
                    finished = true;
                    break;
                } catch (IllegalThreadStateException e) {
                    Thread.sleep(60);
                }
            }
            if (!finished) {
                // 先礼后兵：普通终止对 proot 拉起的子进程树无效，超时就强制杀掉整棵进程树。
                // 以前只 destroy 顶层进程，里面 fork 出来的 python/node 会继续跑，
                // 用户看到的是「说超时了，CPU 还在满转」。
                killTree(p);
                synchronized (sb) {
                    sb.append("\n[已超时 ").append(timeoutMs / 1000).append(" 秒，进程树被终止]");
                }
                r.ok = false;
            } else {
                reader.join(1000);
                r.ok = code == 0;
                if (code != 0) {
                    synchronized (sb) {
                        sb.append("\n[退出码 ").append(code).append("]");
                    }
                }
            }
            if (cut[0]) {
                synchronized (sb) {
                    sb.append("\n[输出超过 ").append(outputCap)
                            .append(" 字符，后面的内容已截断；需要完整输出请把结果写到文件再 READ]");
                }
            }
        } catch (Throwable t) {
            r.ok = false;
            sb.append("启动失败：").append(t.getMessage() == null ? t.toString() : t.getMessage());
        } finally {
            if (p != null) {
                try { p.destroy(); } catch (Exception ignored) { }
            }
        }
        String out;
        synchronized (sb) {
            out = sb.toString().trim();
        }
        r.output = out.length() == 0 ? "（没有输出）" : out;
        return r;
    }

    private static String shellQuote(String s) {
        return "'" + s.replace("'", "'\\''") + "'";
    }

    /**
     * 连同子进程一起杀掉：先按 /proc 递下所有子 pid，逐个 kill，再杀顶层。
     * 都取自本进程 uid，所以普通应用权限就够；拿不到 /proc 时就只能尽力而为。
     */
    private static void killTree(Process p) {
        try {
            java.lang.reflect.Method m = p.getClass().getMethod("pid");
            m.setAccessible(true);
            Object v = m.invoke(p);
            if (v instanceof Long) {
                killChildren(((Long) v).longValue(), 0);
            }
        } catch (Throwable ignored) {
        }
        try {
            p.destroy();
        } catch (Throwable ignored) {
        }
        try {
            p.destroyForcibly();
        } catch (Throwable ignored) {
        }
    }

    private static void killChildren(long pid, int depth) {
        if (depth > 5) return;
        try {
            File t = new File("/proc/" + pid + "/task");
            File[] tasks = t.listFiles();
            if (tasks != null) {
                for (File task : tasks) {
                    File cf = new File(task, "children");
                    String s = Util.readText(cf);
                    if (s == null) continue;
                    for (String sp : s.trim().split("\\s+")) {
                        if (sp.length() == 0) continue;
                        long cp = Long.parseLong(sp);
                        killChildren(cp, depth + 1);
                        try {
                            android.os.Process.killProcess((int) cp);
                        } catch (Throwable ignored) {
                        }
                    }
                }
            }
        } catch (Throwable ignored) {
        }
    }
}