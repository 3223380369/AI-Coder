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
            File f = ws.resolve(Util.safeName(name));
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
            Result node = runNode(name);
            if (node != null) return node;
            Result rh = runJs(code, name.length() == 0 ? "snippet.js" : name);
            rh.output = rh.output + "\n（这次用的是内置 JS 引擎，不支持 require/fetch；"
                    + "联网装好 Node 后同样的文件会自动改用真 Node 跑。）";
            return rh;
        }
        if (ext.equals("html") || ext.equals("htm")) {
            Result r = new Result();
            r.ok = true;
            r.output = "这是网页文件，已交给内置预览器渲染（在工作区里打开即可看到效果）。";
            return r;
        }
        if (ext.equals("c")) {
            return runC(name);
        }
        boolean isPy = ext.equals("py") || name.equalsIgnoreCase("py")
                || name.equalsIgnoreCase("python") || name.equalsIgnoreCase("python3");
        if (isPy) {
            // 只写了「py」或者给的是代码块时，工作区里根本没有这个文件。
            // 原来的写法直接把名字拼给 python3，代码块等于被丢掉，跑的是一个不存在的文件。
            String pyTarget = name;
            boolean fileReady = false;
            if (!inline && name.indexOf('.') >= 0) {
                File nf = ws.resolve(Util.safeName(name));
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
            if (!r.ok && r.output.indexOf("not found") >= 0) {
                r.output = r.output + "\n提示：沙箱里还没装 Python。发送 <<RUN: apk add python3>> 可以联网安装（约 50MB）。";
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
            r.output = "（Linux 沙箱没起来，无法编译 C）";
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

    private Result runJs(final String code, final String filename) {
        final Result r = new Result();
        final StringBuilder sb = new StringBuilder();
        final long deadline = System.currentTimeMillis() + Math.min(timeoutMs, 60000);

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

    private Result runShell(String cmd, int timeoutMs) {
        Result r = new Result();
        final StringBuilder sb = new StringBuilder();
        Process p = null;
        boolean inSandbox = false;
        try {
            // 优先跑在自带的 Alpine 沙箱里；环境没准备好时才退回系统 sh。
            inSandbox = sandbox.ensure();
            ProcessBuilder pb;
            if (inSandbox) {
                pb = sandbox.newShell(cmd);
            } else {
                pb = new ProcessBuilder("/system/bin/sh", "-c", cmd);
                pb.directory(ws.dir());
                pb.redirectErrorStream(true);
            }
            p = pb.start();
            try {
                OutputStreamWriter w = new OutputStreamWriter(p.getOutputStream());
                w.close();
            } catch (Exception ignored) {
            }
            final Process fp = p;
            Thread reader = new Thread(new Runnable() {
                @Override
                public void run() {
                    try {
                        BufferedReader br = new BufferedReader(new InputStreamReader(fp.getInputStream()));
                        String line;
                        while ((line = br.readLine()) != null) {
                            synchronized (sb) {
                                if (sb.length() < outputCap) sb.append(line).append('\n');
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
                p.destroy();
                synchronized (sb) {
                    sb.append("\n[已超时 ").append(timeoutMs / 1000).append(" 秒，进程被终止]");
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
}