package com.codeagent.local;

import android.content.Context;

import java.io.BufferedReader;
import java.io.File;
import java.io.FileOutputStream;
import java.io.InputStream;
import java.io.InputStreamReader;
import java.io.OutputStream;
import java.net.HttpURLConnection;
import java.net.URL;
import java.util.ArrayList;
import java.util.List;
import java.util.concurrent.ArrayBlockingQueue;
import java.util.concurrent.TimeUnit;

/**
 * Lightpanda 内核：把官方 aarch64 Linux 版放进 proot 的 Ubuntu 底座里跑。
 *
 * 为什么要底座：官方 README 写明没有 Android 构建，发的是 glibc 动态链接的 Linux 二进制，
 * Android 的 Bionic 没有 /lib/ld-linux-aarch64.so.1，直接执行会报
 * "cannot execute: required file not found"。底座里正好带 glibc 和 ld.so。
 *
 * 真机实测（PTP-AN10）：底座内 `lightpanda version` 返回 1.1.0-nightly.13659；
 * `lightpanda mcp` 能起，initialize 返回完整工具说明。
 *
 * 这一层只干三件事：装内核、起进程、按 MCP 协议收发一行一条的 JSON-RPC。
 * 网页怎么读怎么点，全交给内核自己的工具（tree / markdown / click / fill / scroll / evaluate …）。
 */
public final class Lightpanda {

    /** 下载地址：官方 nightly，第二个是镜像，主地址失败时换。 */
    public static final String[] URLS = {
            "https://github.com/lightpanda-io/browser/releases/download/nightly/lightpanda-aarch64-linux",
            "https://gh-proxy.com/https://github.com/lightpanda-io/browser/releases/download/nightly/lightpanda-aarch64-linux"
    };

    /** 真实体积（HEAD 实测 75,599,944）。低于 60M 一律当没下完。 */
    public static final long EXPECT = 75599944L;

    public interface Progress {
        void on(String stage, long done, long total);
    }

    private Lightpanda() {
    }

    /** 内核落地位置：底座内的 /opt/lightpanda。放进底座里，proot 内才看得见。 */
    public static File bin(Context c) {
        return new File(new File(BaseRoot.baseDir(c), "opt"), "lightpanda");
    }

    public static boolean baseReady(Context c) {
        return BaseRoot.installed(c);
    }

    public static boolean installed(Context c) {
        File f = bin(c);
        return f.isFile() && f.length() > 60L * 1024 * 1024;
    }

    public static String state(Context c) {
        if (!baseReady(c)) return "缺 Ubuntu 底座（约 30M）。Lightpanda 是 glibc 程序，必须跑在底座里";
        if (!installed(c)) return "底座已就绪；内核未下载（约 72M，一次装好长期用）";
        return "已就绪 · 内核 " + (bin(c).length() / 1048576) + " MB";
    }

    // ---------------------------------------------------------------- 安装

    /** 下载内核（断点续传，.part 落地，校验体积后改名并加执行位）。 */
    public static void download(Context c, Progress p) throws Exception {
        File dst = bin(c);
        File dir = dst.getParentFile();
        if (dir != null && !dir.exists()) dir.mkdirs();
        File part = new File(dst.getPath() + ".part");
        long have = part.exists() ? part.length() : 0;
        if (have >= EXPECT) {
            part.renameTo(dst);
            makeExec(dst);
            if (p != null) p.on("内核已在本地（" + (dst.length() / 1048576) + " MB）", dst.length(), dst.length());
            return;
        }
        Exception last = null;
        for (String urlStr : URLS) {
            try {
                fetch(urlStr, part, have, p);
                if (part.length() < 60L * 1024 * 1024) {
                    throw new Exception("下载不完整（" + (part.length() / 1048576) + " MB），再点一次会从断点接着下");
                }
                if (dst.exists()) dst.delete();
                if (!part.renameTo(dst)) throw new Exception("改名失败，可能空间不足");
                makeExec(dst);
                if (p != null) p.on("内核装好：" + (dst.length() / 1048576) + " MB", dst.length(), dst.length());
                return;
            } catch (Exception e) {
                last = e;
            }
        }
        throw last == null ? new Exception("下载失败") : last;
    }

    private static void fetch(String urlStr, File part, long have, Progress p) throws Exception {
        HttpURLConnection conn = null;
        try {
            conn = (HttpURLConnection) new URL(urlStr).openConnection();
            conn.setConnectTimeout(20000);
            conn.setReadTimeout(60000);
            conn.setRequestProperty("User-Agent", Util.UA);
            if (have > 0) conn.setRequestProperty("Range", "bytes=" + have + "-");
            int code = conn.getResponseCode();
            boolean append;
            long total;
            if (code == 206) {
                append = true;
                total = EXPECT;
            } else if (code == 200) {
                append = false;
                have = 0;
                total = conn.getContentLength() > 0 ? conn.getContentLength() : EXPECT;
            } else if (code == 416) {
                return;   // 已经下全
            } else {
                throw new Exception("服务器返回 " + code);
            }
            InputStream in = conn.getInputStream();
            OutputStream os = new FileOutputStream(part, append);
            long done = have;
            long last = 0;
            byte[] buf = new byte[65536];
            int k;
            try {
                while ((k = in.read(buf)) > 0) {
                    os.write(buf, 0, k);
                    done += k;
                    long now = System.currentTimeMillis();
                    if (p != null && now - last > 400) {
                        last = now;
                        p.on("正在下载 Lightpanda 内核…", done, total);
                    }
                }
                os.flush();
            } finally {
                try { os.close(); } catch (Throwable ignored) { }
                try { in.close(); } catch (Throwable ignored) { }
            }
        } finally {
            if (conn != null) conn.disconnect();
        }
    }

    private static void makeExec(File f) {
        try {
            android.system.Os.chmod(f.getAbsolutePath(), 0755);
        } catch (Throwable t) {
            f.setExecutable(true, false);
        }
    }

    /**
     * 灌根证书。Ubuntu 最小底座里根本没有 /etc/ssl，内核一碰 https 就 SslConnectError。
     * 把打包进 assets 的 Mozilla 根证书集落到底座里，同时铺两个最常见路径，
     * 免得不同 TLS 库各认一个地方。
     */
    public static void ensureCerts(Context c) {
        File root = BaseRoot.baseDir(c);
        if (root == null || !root.isDirectory()) return;
        File pem = new File(root, "etc/ssl/certs/ca-certificates.crt");
        try {
            if (pem.isFile() && pem.length() > 50000) return;   // 已经有了，不重复写
            File dir = pem.getParentFile();
            if (dir != null && !dir.exists()) dir.mkdirs();
            java.io.InputStream in = c.getAssets().open("cacert.pem");
            java.io.OutputStream out = new java.io.FileOutputStream(pem);
            byte[] buf = new byte[32768];
            int n;
            while ((n = in.read(buf)) > 0) out.write(buf, 0, n);
            out.close();
            in.close();
            File rhel = new File(root, "etc/pki/tls/certs");
            if (!rhel.exists()) rhel.mkdirs();
            java.io.FileOutputStream o2 = new java.io.FileOutputStream(new File(rhel, "ca-bundle.crt"));
            java.io.FileInputStream i2 = new java.io.FileInputStream(pem);
            while ((n = i2.read(buf)) > 0) o2.write(buf, 0, n);
            i2.close();
            o2.close();
        } catch (Throwable ignored) {
        }
    }

    // ---------------------------------------------------------------- 进程

    /** 组装 proot 命令行；底座里的 PATH 与 DNS 由底座自己带。 */
    private static List<String> prootArgs(Context ctx, String inner) {
        String nat = ctx.getApplicationInfo().nativeLibraryDir;
        List<String> a = new ArrayList<String>();
        a.add(nat + "/libproot_exec.so");
        a.add("-r");
        a.add(BaseRoot.baseDir(ctx).getAbsolutePath());
        a.add("-0");
        a.add("-l");
        a.add("--kill-on-exit");
        a.add("-w");
        a.add("/root");
        a.add("-b");
        a.add("/dev");
        a.add("-b");
        a.add("/proc");
        a.add("-b");
        a.add("/sys");
        File tmp = new File(ctx.getFilesDir(), "tmp");
        if (!tmp.exists()) tmp.mkdirs();
        a.add("-b");
        a.add(tmp.getAbsolutePath() + ":/tmp");
        a.add("/bin/sh");
        a.add("-lc");
        a.add(inner);
        return a;
    }

    private static ProcessBuilder builder(Context ctx, String inner) {
        ProcessBuilder pb = new ProcessBuilder(prootArgs(ctx, inner));
        String nat = ctx.getApplicationInfo().nativeLibraryDir;
        pb.directory(ctx.getFilesDir());
        pb.environment().put("PROOT_LOADER", nat + "/libproot_loader.so");
        pb.environment().put("LD_LIBRARY_PATH", nat);
        pb.environment().put("PROOT_TMP_DIR", new File(ctx.getFilesDir(), "tmp").getAbsolutePath());
        // Android 上 proot 的 seccomp 加速基本都会崩，这里直接关掉
        pb.environment().put("PROOT_NO_SECCOMP", "1");
        pb.environment().put("HOME", "/root");
        pb.environment().put("PATH", "/usr/local/sbin:/usr/local/bin:/usr/sbin:/usr/bin:/sbin:/bin");
        pb.environment().put("LANG", "C.UTF-8");
        // 不同 TLS 栈认的位置不一样，三处都指过去，省得又冒 SslConnectError
        pb.environment().put("SSL_CERT_FILE", "/etc/ssl/certs/ca-certificates.crt");
        pb.environment().put("SSL_CERT_DIR", "/etc/ssl/certs");
        pb.environment().put("CURL_CA_BUNDLE", "/etc/ssl/certs/ca-certificates.crt");
        return pb;
    }

    /** 一次性执行：跑完收 stdout，超时就杀掉。 */
    public static String once(Context ctx, String inner, long timeoutSec) throws Exception {
        if (!baseReady(ctx)) throw new Exception("先装 Ubuntu 底座（设置 → 沙箱 / 底座）");
        if (!installed(ctx)) throw new Exception("Lightpanda 内核还没下载");
        BaseRoot.writeResolv(BaseRoot.baseDir(ctx));
        ensureCerts(ctx);
        Process p = builder(ctx, inner).start();
        StringBuilder sb = new StringBuilder();
        try {
            BufferedReader r = new BufferedReader(new InputStreamReader(p.getInputStream(), "UTF-8"));
            long deadline = System.currentTimeMillis() + timeoutSec * 1000;
            String line;
            while ((line = r.readLine()) != null) {
                sb.append(line).append('\n');
                if (System.currentTimeMillis() > deadline) break;
                if (sb.length() > 400000) break;
            }
            p.waitFor(Math.max(1000, deadline - System.currentTimeMillis()), TimeUnit.MILLISECONDS);
        } finally {
            try { p.destroy(); } catch (Throwable ignored) { }
        }
        return sb.toString();
    }

    // ---------------------------------------------------------------- MCP

    /**
     * 常驻的 MCP 会话：一个 lightpanda mcp 子进程 + 一行一条 JSON-RPC。
     * 页面状态活在这个进程里，所以「先 goto 再 click」才成立；每次重新起进程会丢会话。
     */
    public static final class Mcp {

        private static Mcp inst;

        public static synchronized Mcp get() {
            if (inst == null) inst = new Mcp();
            return inst;
        }

        private Process proc;
        private OutputStream out;
        private ArrayBlockingQueue<String> lines;
        private int seq = 0;
        private volatile String lastError = "";

        public synchronized boolean alive() {
            return proc != null && proc.isAlive();
        }

        public synchronized String lastError() {
            return lastError;
        }

        private void start(Context ctx) throws Exception {
            stop();
            BaseRoot.writeResolv(BaseRoot.baseDir(ctx));
            ensureCerts(ctx);
            proc = builder(ctx, "/opt/lightpanda mcp").redirectErrorStream(false).start();
            out = proc.getOutputStream();
            final InputStream in = proc.getInputStream();
            lines = new ArrayBlockingQueue<String>(256);
            Thread t = new Thread(new Runnable() {
                @Override
                public void run() {
                    try {
                        BufferedReader r = new BufferedReader(new InputStreamReader(in, "UTF-8"));
                        String line;
                        while ((line = r.readLine()) != null) {
                            if (line.trim().length() > 0) lines.offer(line);
                        }
                    } catch (Throwable ignored) {
                    }
                }
            }, "lp-mcp-out");
            t.setDaemon(true);
            t.start();
            // 握手：initialize → notifications/initialized
            String init = "{\"jsonrpc\":\"2.0\",\"id\":1,\"method\":\"initialize\",\"params\":"
                    + "{\"protocolVersion\":\"2024-11-05\",\"capabilities\":{},"
                    + "\"clientInfo\":{\"name\":\"ai-coder\",\"version\":\"1\"}}}";
            send(init);
            String ack = waitFor(1, 30);
            if (ack == null) throw new Exception("内核没回应 initialize：" + lastError);
            send("{\"jsonrpc\":\"2.0\",\"method\":\"notifications/initialized\"}");
        }

        /** 调一个内核工具，返回它给的文本。 */
        public synchronized String call(Context ctx, String tool, String argsJson) throws Exception {
            if (!alive()) start(ctx);
            int id = ++seq + 1;
            String msg = "{\"jsonrpc\":\"2.0\",\"id\":" + id + ",\"method\":\"tools/call\",\"params\":"
                    + "{\"name\":\"" + tool + "\",\"arguments\":" + (argsJson == null ? "{}" : argsJson) + "}}";
            send(msg);
            String line = waitFor(id, 120);
            if (line == null) throw new Exception("内核没回应（可能页面卡住或进程死了）：" + lastError);
            return textOf(line);
        }

        private void send(String s) throws Exception {
            out.write((s + "\n").getBytes("UTF-8"));
            out.flush();
        }

        /** 等到指定 id 的响应；顺手把 error 字段记下来，返回原行。 */
        private String waitFor(int id, int timeoutSec) {
            long deadline = System.currentTimeMillis() + timeoutSec * 1000L;
            while (System.currentTimeMillis() < deadline) {
                String line;
                try {
                    line = lines.poll(500, TimeUnit.MILLISECONDS);
                } catch (InterruptedException e) {
                    return null;
                }
                if (line == null) {
                    if (!alive()) return null;
                    continue;
                }
                if (!line.contains("\"id\":" + id)) continue;
                if (line.contains("\"error\"")) lastError = line;
                return line;
            }
            return null;
        }

        /** 从 JSON-RPC 响应里取人话：优先 result.content[].text，其次 result 原文。 */
        private String textOf(String line) {
            try {
                org.json.JSONObject o = new org.json.JSONObject(line);
                if (o.has("error")) return "[内核报错] " + o.optJSONObject("error");
                org.json.JSONObject r = o.optJSONObject("result");
                if (r == null) return line;
                org.json.JSONArray content = r.optJSONArray("content");
                if (content != null) {
                    StringBuilder sb = new StringBuilder();
                    for (int i = 0; i < content.length(); i++) {
                        org.json.JSONObject c = content.optJSONObject(i);
                        if (c == null) continue;
                        String t = c.optString("text", "");
                        if (t.length() > 0) {
                            if (sb.length() > 0) sb.append('\n');
                            sb.append(t);
                        }
                    }
                    if (sb.length() > 0) return sb.toString();
                }
                if (r.has("structuredContent")) return r.opt("structuredContent").toString();
                return r.toString();
            } catch (Throwable t) {
                return line;
            }
        }

        public synchronized void stop() {
            try {
                if (out != null) out.close();
            } catch (Throwable ignored) {
            }
            try {
                if (proc != null) proc.destroy();
            } catch (Throwable ignored) {
            }
            proc = null;
            out = null;
        }
    }
}
