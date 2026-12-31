package com.codeagent.local;

import android.app.Activity;

import java.io.File;

/**
 * 本机接口服务：把 App 内的本地模型包装成标准接口，供别的程序或局域网设备调用。
 *
 * <p>三件事：按设置启停服务、把请求转成本地推理、空闲时把「专为接口加载」的那份模型卸掉。
 * 推理与 App 内对话共用同一份已加载权重，不重复吃内存。</p>
 */
public class LocalApi {

    /** 界面要的宿主能力：智能体（判断是否忙）、引擎、配置，以及加载路径与状态的读写。 */
    public interface Host {
        Agent agent();

        LlmEngine engine();

        Prefs prefs();

        String loadedPath();

        void loadedPath(String p);

        /** 当前这份模型是不是「只为接口加载」的：是的话空闲可以卸，App 内刚用过的不动。 */
        boolean httpLoadedOnly();

        void httpLoadedOnly(boolean b);

        void setHttpStatus(String s);

        void statusChanged();
    }

    private final Activity a;
    private final Host host;
    private final Object lock = new Object();
    /** 正在跑的接口请求数：下载完成要卸引擎前必须先看这个，不然会把别人正在用的模型抽走。 */
    private static final java.util.concurrent.atomic.AtomicInteger IN_FLIGHT =
            new java.util.concurrent.atomic.AtomicInteger(0);
    private HttpServer server;
    private boolean lanBound = false;

    public LocalApi(Activity a, Host host) {
        this.a = a;
        this.host = host;
    }

    /** 按当前设置启停：关着就停；开着就保证监听端口与绑定范围跟设置一致。 */
    public void sync() {
        try {
            Prefs prefs = host.prefs();
            boolean on = prefs.b(Prefs.K_HTTP_ON, false);
            int port = prefs.i(Prefs.K_HTTP_PORT, 11434);
            if (!on) {
                stop();
                host.setHttpStatus("已关闭");
                return;
            }
            boolean lan = prefs.b(Prefs.K_HTTP_LAN, false);
            boolean noToken = prefs.str(Prefs.K_HTTP_TOKEN, "").length() == 0;
            if (server == null || !server.isRunning() || server.port() != port || lanBound != lan) {
                if (server != null) server.stop();
                server = new HttpServer(a, new HttpServer.Llm() {
                    @Override
                    public String modelName() {
                        String p = host.prefs().modelPath();
                        if (p == null || p.length() == 0) return "";
                        return new File(p).getName().replace(".gguf", "");
                    }

                    @Override
                    public String chat(String sys, String user, int maxTok, String model) throws Exception {
                        return LocalApi.this.chat(sys, user, maxTok, model);
                    }

                    @Override
                    public boolean idleUnload() {
                        return LocalApi.this.idleUnload();
                    }
                });
                boolean ok = server.start(port, lan);
                lanBound = lan;
                host.setHttpStatus(ok ? runningText(lan, port, noToken)
                        : "启动失败（端口被占？看 files/debug_http.txt）");
            } else {
                host.setHttpStatus(runningText(lan, port, noToken));
            }
        } catch (Throwable t) {
            App.append("debug_http.txt", "[HTTP] 启停异常 " + t);
        }
    }

    private static String runningText(boolean lan, int port, boolean noToken) {
        // 空令牌 + 局域网监听时，服务端会一律拒绝外部请求；这里不能再说“可直连”，
        // 那是把最危险的状态说成能用。如实写成“已拒绝”。
        return "运行中 · " + (lan ? "0.0.0.0" : "127.0.0.1") + ":" + port
                + (lan && noToken ? " · ⚠ 令牌为空，局域网请求一律被拒绝（先填令牌）" : "");
    }

    /**
     * 按请求里的 model 选模型文件：
     * 空 / 与当前同名 → 用当前；能按名字（或去掉 .gguf 后的名字）在 models 目录里找到 → 用那个；
     * 找不到就退回当前，但记一条日志，不至于「用户以为切了模型其实没切」。
     */
    private String pickModel(Prefs prefs, String want) {
        String cur = prefs.modelPath();
        String w = want == null ? "" : want.trim();
        if (w.length() == 0) return cur;
        String curName = cur == null ? "" : new File(cur).getName();
        if (w.equalsIgnoreCase(curName) || (curName.length() > 5
                && w.equalsIgnoreCase(curName.substring(0, curName.length() - 5)))) {
            return cur;
        }
        try {
            java.util.List<File> all = new java.util.ArrayList<File>();
            for (File base : ModelDir.all(a)) collectGguf(base, all, 0);
            for (File f : all) {
                String n = f.getName();
                String shortName = n.toLowerCase(java.util.Locale.US).endsWith(".gguf")
                        ? n.substring(0, n.length() - 5) : n;
                if (n.equalsIgnoreCase(w) || shortName.equalsIgnoreCase(w)) {
                    App.append("debug_http.txt", "[接口] 按请求切换模型：" + n);
                    return f.getAbsolutePath();
                }
            }
        } catch (Throwable ignored) {
        }
        App.append("debug_http.txt", "[接口] 请求的模型不存在：" + w + "，继续用当前模型");
        return cur;
    }

    private static void collectGguf(File d, java.util.List<File> out, int depth) {
        if (d == null || !d.isDirectory() || depth > 4) return;
        File[] fs = d.listFiles();
        if (fs == null) return;
        for (File f : fs) {
            if (f.isDirectory()) collectGguf(f, out, depth + 1);
            else if (f.getName().toLowerCase(java.util.Locale.US).endsWith(".gguf")) out.add(f);
        }
    }

    /** 当前有没有接口请求正在跑：下载完成要卸载引擎前必须先问这一句。 */
    public static boolean busy() {
        return IN_FLIGHT.get() > 0;
    }

    /** 本机接口此刻是否正在处理请求（含排队中的握手），换模型/卸载前用它判断。 */
    public boolean serverBusy() {
        HttpServer s = server;
        return s != null && s.isBusy();
    }

    /** 接口请求的推理入口：和 App 内对话共用一份已加载模型，避免两份权重抢内存。 */
    private String chat(String sys, String user, int maxTok, String wantModel) throws Exception {
        IN_FLIGHT.incrementAndGet();
        try {
            return chatInner(sys, user, maxTok, wantModel);
        } finally {
            IN_FLIGHT.decrementAndGet();
        }
    }

    private String chatInner(String sys, String user, int maxTok, String wantModel) throws Exception {
        Agent agent = host.agent();
        LlmEngine engine = host.engine();
        Prefs prefs = host.prefs();
        if (agent != null && agent.isBusy()) {
            throw new HttpServer.ApiError("BUSY", 503, "App 内正在对话，稍后再试");
        }
        synchronized (lock) {
            String path = pickModel(prefs, wantModel);
            if (path == null || path.length() == 0 || !new File(path).exists()) {
                throw new HttpServer.ApiError("NO_MODEL", 404, "没有选中的模型文件");
            }
            if (!engine.isLoaded() || !path.equals(host.loadedPath())) {
                // 换模型前必须先真卸掉；卸不掉（另一路还在生成）就如实报忙，
                // 绝不能在半旧半新的状态上直接 load。
                if (!engine.unload()) {
                    throw new HttpServer.ApiError("BUSY", 503, "引擎还在生成，换模型这次没做成，稍后再试");
                }
                host.loadedPath("");
                long needMb = Math.max(300, new File(path).length() / (1024 * 1024)
                        + (long) prefs.i(Prefs.K_CTX, Prefs.DEF_CTX) / 1024 * 24);
                long avail = new DeviceProfile(a).availMb;
                if (avail < needMb) {
                    throw new HttpServer.ApiError("OOM", 507,
                            "可用内存 " + avail + "MB，装不下约 " + needMb + "MB（权重+KV）");
                }
                // 界面走的那条加载链路会对清单；接口这条路同一个引擎、同一份文件，也要对一遍，
                // 否则从这里进来就能绕开校验。
                ModelIntegrity.Status ms = ModelIntegrity.check(new File(path));
                if (ms.blocked()) {
                    throw new HttpServer.ApiError("CHECKSUM", 422, ms.text().replace('\n', ' '));
                }
                if (!engine.load(path, prefs.i(Prefs.K_CTX, Prefs.DEF_CTX), prefs.i(Prefs.K_THREADS, 6))) {
                    // 接口这条路的失败也进同一份加载诊断：不然只有界面走的那次有记录，用 API 调用时查不到原因
                    int ctxWant = prefs.i(Prefs.K_CTX, Prefs.DEF_CTX);
                    String diag = LoadDiag.recordFailed(a, path, ctxWant, prefs.i(Prefs.K_THREADS, 6),
                            0, 0, 0, engine.getLastError());
                    throw new HttpServer.ApiError("LOAD_FAIL", 500, diag.replace('\n', ' '));
                }
                host.loadedPath(path);
                host.httpLoadedOnly(true);
            }
            String[] roles = {"system", "user"};
            String[] contents = {sys == null ? "你是一个本地助手，回答简洁准确。" : sys, user};
            String prompt = engine.formatChat(roles, contents, true);
            int mt = Math.max(16, maxTok);
            if (engine.isRunning()) {
                // 界面那边可能刚好在这几毫秒里开始了一轮；引擎只允许一路生成，
                // 这里必须提前判出来并如实报忙，不能让请求白等到超时。
                throw new HttpServer.ApiError("BUSY", 503, "模型正在被 App 界面占用，等它跑完再试");
            }
            engine.start(prompt, null, mt, prefs.f(Prefs.K_TEMP, 0.7f), prefs.f(Prefs.K_TOPP, 0.9f), 20,
                    prefs.f(Prefs.K_REPEAT, 1.1f), prefs.i(Prefs.K_SEED, 42));
            int capMs = new Tuning(prefs, new DeviceProfile(a)).genTimeoutMs();
            long deadline = capMs <= 0 ? Long.MAX_VALUE : System.currentTimeMillis() + capMs;
            boolean timedOut = false;
            while (engine.isRunning()) {
                if (System.currentTimeMillis() >= deadline) {
                    timedOut = true;
                    break;
                }
                try {
                    Thread.sleep(120);
                } catch (InterruptedException ignored) {
                }
            }
            String out = engine.poll();
            if (engine.isRunning()) engine.cancel();
            if (timedOut) {
                // 超时就明确报 504：以前把半截内容当 200 返回，客户端会以为答案完整
                throw new HttpServer.ApiError("TIMEOUT", 504,
                        "生成超时（" + (capMs / 1000) + " 秒），已取消；部分内容没有返回");
            }
            return out == null ? "" : TextKit.cleanModelOutput(out);
        }
    }

    /** 空闲看门狗回调：只卸「为接口加载」的那一份，App 内刚用过的不动。 */
    private boolean idleUnload() {
        if (!host.httpLoadedOnly()) return false;
        Agent agent = host.agent();
        if (agent != null && agent.isBusy()) return false;
        LlmEngine engine = host.engine();
        synchronized (lock) {
            if (!host.httpLoadedOnly() || !engine.isLoaded()) return false;
            String name = host.loadedPath();
            if (!engine.unload()) {
                // 还有一路在生成：这次不卸，等下一轮看门狗再试，别把状态改乱
                App.append("debug_http.txt", "[HTTP] 空闲卸载跳过：引擎仍在生成");
                return false;
            }
            host.loadedPath("");
            host.httpLoadedOnly(false);
            App.append("debug_http.txt", "[HTTP] 空闲卸载：" + name);
            host.setHttpStatus("运行中 · 模型已空闲卸载（下次请求自动重载）");
            host.statusChanged();
            return true;
        }
    }

    public void stop() {
        if (server != null) {
            try {
                server.stop();
            } catch (Throwable ignored) {
            }
            server = null;
        }
    }

    /** 连接卡：把地址、端口、令牌、怎么用写在一起，复制给别的设备就能照做。 */
    public static String card(Prefs prefs) {
        int port = prefs.i(Prefs.K_HTTP_PORT, 11434);
        boolean on = prefs.b(Prefs.K_HTTP_ON, false);
        boolean lan = prefs.b(Prefs.K_HTTP_LAN, false);
        String token = prefs.str(Prefs.K_HTTP_TOKEN, "").trim();
        String ip = lan ? Util.lanIp() : "";
        if (ip.length() == 0) ip = "127.0.0.1";
        StringBuilder sb = new StringBuilder();
        sb.append("服务：").append(on ? "已开启" : "未开启")
                .append(" · ").append(lan ? "局域网可连" : "仅本机").append("\n");
        sb.append("地址：http://").append(ip).append(":").append(port).append("\n");
        sb.append("令牌：").append(token.length() == 0 ? "（空）" : token).append("\n");
        if (token.length() > 0) {
            sb.append("请求头：Authorization: Bearer ").append(token).append("\n");
        } else if (lan) {
            sb.append("提醒：局域网开着但令牌是空的，外部请求会被一律拒绝\n");
        }
        sb.append("接口：GET /api/tags · POST /api/chat · POST /v1/chat/completions\n");
        sb.append("用数据线时也可以：adb forward tcp:").append(port).append(" tcp:").append(port)
                .append("，然后访问 127.0.0.1:").append(port);
        return sb.toString();
    }
}
