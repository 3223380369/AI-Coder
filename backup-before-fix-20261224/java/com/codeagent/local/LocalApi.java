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
            boolean on = prefs.b("http_on", false);
            int port = prefs.i("http_port", 11434);
            if (!on) {
                stop();
                host.setHttpStatus("已关闭");
                return;
            }
            boolean lan = prefs.b("http_lan", false);
            boolean noToken = prefs.str("http_token", "").length() == 0;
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
                    public String chat(String sys, String user, int maxTok) throws Exception {
                        return LocalApi.this.chat(sys, user, maxTok);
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
        return "运行中 · " + (lan ? "0.0.0.0" : "127.0.0.1") + ":" + port
                + (lan && noToken ? " · ⚠ 未设 token，同网段可直连" : "");
    }

    /** 接口请求的推理入口：和 App 内对话共用一份已加载模型，避免两份权重抢内存。 */
    private String chat(String sys, String user, int maxTok) throws Exception {
        Agent agent = host.agent();
        LlmEngine engine = host.engine();
        Prefs prefs = host.prefs();
        if (agent != null && agent.isBusy()) {
            throw new HttpServer.ApiError("BUSY", 503, "App 内正在对话，稍后再试");
        }
        synchronized (lock) {
            String path = prefs.modelPath();
            if (path == null || path.length() == 0 || !new File(path).exists()) {
                throw new HttpServer.ApiError("NO_MODEL", 404, "没有选中的模型文件");
            }
            if (!engine.isLoaded() || !path.equals(host.loadedPath())) {
                engine.unload();
                host.loadedPath("");
                long needMb = Math.max(300, new File(path).length() / (1024 * 1024)
                        + (long) prefs.i(Prefs.K_CTX, Prefs.DEF_CTX) / 1024 * 24);
                long avail = new DeviceProfile(a).availMb;
                if (avail < needMb) {
                    throw new HttpServer.ApiError("OOM", 507,
                            "可用内存 " + avail + "MB，装不下约 " + needMb + "MB（权重+KV）");
                }
                if (!engine.load(path, prefs.i(Prefs.K_CTX, Prefs.DEF_CTX), prefs.i(Prefs.K_THREADS, 6))) {
                    throw new HttpServer.ApiError("LOAD_FAIL", 500, "模型加载失败：" + engine.getLastError());
                }
                host.loadedPath(path);
                host.httpLoadedOnly(true);
            }
            String[] roles = {"system", "user"};
            String[] contents = {sys == null ? "你是一个本地助手，回答简洁准确。" : sys, user};
            String prompt = engine.formatChat(roles, contents, true);
            int mt = Math.max(16, maxTok);
            engine.start(prompt, null, mt, prefs.f(Prefs.K_TEMP, 0.7f), prefs.f(Prefs.K_TOPP, 0.9f), 20,
                    prefs.f(Prefs.K_REPEAT, 1.1f), prefs.i(Prefs.K_SEED, 42));
            int capMs = new Tuning(prefs, new DeviceProfile(a)).genTimeoutMs();
            long deadline = capMs <= 0 ? Long.MAX_VALUE : System.currentTimeMillis() + capMs;
            while (engine.isRunning() && System.currentTimeMillis() < deadline) {
                try {
                    Thread.sleep(120);
                } catch (InterruptedException ignored) {
                }
            }
            String out = engine.poll();
            if (engine.isRunning()) engine.cancel();
            return out == null ? "" : out;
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
            engine.unload();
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
        int port = prefs.i("http_port", 11434);
        boolean on = prefs.b("http_on", false);
        boolean lan = prefs.b("http_lan", false);
        String token = prefs.str("http_token", "").trim();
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
