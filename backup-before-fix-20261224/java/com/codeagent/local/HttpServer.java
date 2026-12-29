package com.codeagent.local;

import android.content.Context;

import java.io.BufferedInputStream;
import java.io.ByteArrayOutputStream;
import java.io.File;
import java.io.InputStream;
import java.io.OutputStream;
import java.net.InetAddress;
import java.net.ServerSocket;
import java.net.Socket;
import java.nio.charset.Charset;
import java.util.ArrayList;
import java.util.List;
import java.util.Locale;

/**
 * 内置 HTTP 服务：把手机上的 GGUF 模型暴露成 Ollama / OpenAI 兼容接口。
 * 只监听 127.0.0.1（默认），不对外网开放；需要别的设备用时用 adb forward 或自己开热点端口。
 *
 * 为什么用 Java 自己写而不是编 llama-server：
 * 1) llama-server 是独立进程 + 完整 common 库，塞进 APK 要额外 20MB+，还要在沙箱里起进程；
 * 2) 我们已经有 LlmEngine（同一套 llama.cpp），直接在进程内复用，模型只加载一份；
 * 3) 协议层很薄：/api/tags、/api/chat、/api/generate、/v1/models、/v1/chat/completions。
 */
public final class HttpServer {

    /** 由 App 提供的推理后端；返回 null 表示忙/没模型。 */
    public interface Llm {
        String modelName();

        /** 同步跑一次对话；抛异常时由服务端转成 500。 */
        String chat(String system, String user, int maxTokens) throws Exception;

        /** 空闲太久：把「只为 API 加载」的模型卸掉，把内存还给系统。返回是否真的卸了。 */
        boolean idleUnload();
    }

    /** 带错误码的异常：客户端能区分「忙 / 没模型 / 内存不够」，而不是只看一句中文。 */
    public static class ApiError extends Exception {
        public final String code;
        public final int status;

        public ApiError(String code, int status, String msg) {
            super(msg);
            this.code = code;
            this.status = status;
        }
    }

    private final Context ctx;
    private final Llm llm;
    private ServerSocket server;
    private Thread loop;
    private Thread idleWatch;
    private java.util.concurrent.ExecutorService pool;
    private volatile boolean running = false;
    private volatile long lastActive = System.currentTimeMillis();
    private int port = 11434;
    private boolean lanBound = false;

    public HttpServer(Context c, Llm l) {
        ctx = c.getApplicationContext();
        llm = l;
    }

    public synchronized boolean start(int p) {
        return start(p, false);
    }

    /** lan=true 时监听 0.0.0.0（同网段电脑/手机可连），默认只听本机。 */
    public synchronized boolean start(int p, boolean lan) {
        if (running) return true;
        port = p <= 0 ? 11434 : p;
        try {
            server = new ServerSocket(port, 16,
                    InetAddress.getByName(lan ? "0.0.0.0" : "127.0.0.1"));
        } catch (Throwable t) {
            App.append("debug_http.txt", "[HTTP] 启动失败 " + t);
            return false;
        }
        running = true;
        lanBound = lan;
        lastActive = System.currentTimeMillis();
        // 并发接客：一个慢推理不能把后面的请求全堵在 accept 里；推理本身仍由 App 串行化。
        pool = java.util.concurrent.Executors.newFixedThreadPool(4);
        loop = new Thread(new Runnable() {
            public void run() {
                while (running) {
                    Socket s = null;
                    try {
                        s = server.accept();
                        final Socket cs = s;
                        final java.io.InputStream cin = new BufferedInputStream(cs.getInputStream());
                        final java.io.OutputStream cout = cs.getOutputStream();
                        pool.submit(new Runnable() {
                            public void run() {
                                try {
                                    handle(cs, cin, cout);
                                } catch (Throwable t) {
                                    App.append("debug_http.txt", "[HTTP] 处理异常 " + t);
                                } finally {
                                    try {
                                        cs.close();
                                    } catch (Throwable ignored) {
                                    }
                                }
                            }
                        });
                    } catch (Throwable t) {
                        if (running) App.append("debug_http.txt", "[HTTP] 连接异常 " + t);
                        try {
                            if (s != null) s.close();
                        } catch (Throwable ignored) {
                        }
                    }
                }
            }
        }, "http-accept");
        loop.start();
        // 空闲看门狗：按「设置 → 空闲卸载」的分钟数，把只为 API 加载的模型卸掉
        idleWatch = new Thread(new Runnable() {
            public void run() {
                while (running) {
                    try {
                        Thread.sleep(20000);
                    } catch (InterruptedException ignored) {
                        return;
                    }
                    try {
                        int min = new Prefs(ctx).i("idle_min", 5);
                        if (min <= 0 || !new Prefs(ctx).b("idle_unload", true)) continue;
                        if (System.currentTimeMillis() - lastActive > min * 60000L) {
                            boolean did = llm.idleUnload();
                            if (did) {
                                App.append("debug_http.txt", "[HTTP] 空闲 "
                                        + ((System.currentTimeMillis() - lastActive) / 1000)
                                        + "s ≥ " + min + "min，模型已卸载");
                            }
                            lastActive = System.currentTimeMillis();
                        }
                    } catch (Throwable t) {
                        App.append("debug_http.txt", "[HTTP] 空闲卸载异常 " + t);
                    }
                }
            }
        }, "http-idle");
        idleWatch.start();
        App.append("debug_http.txt", "[HTTP] 已监听 " + (lanBound ? "0.0.0.0" : "127.0.0.1") + ":" + port
                + " · 并发 4 · 空闲卸载开" + (apiToken() != null && apiToken().length() > 0 ? " · token 校验开" : ""));
        return true;
    }

    public synchronized void stop() {
        running = false;
        try {
            if (server != null) server.close();
        } catch (Throwable ignored) {
        }
        server = null;
        try {
            if (pool != null) pool.shutdownNow();
        } catch (Throwable ignored) {
        }
        pool = null;
        App.append("debug_http.txt", "[HTTP] 已停止");
    }

    public boolean isRunning() {
        return running;
    }

    public int port() {
        return port;
    }

    /** 访问令牌：空表示不校验（仅本机时默认空，开放局域网时建议填一个）。 */
    private String apiToken() {
        return new Prefs(ctx).str("http_token", "");
    }

    // ---------------------------------------------------------------- 协议处理

    private void handle(Socket s, InputStream in, OutputStream out) throws Exception {
        s.setSoTimeout(60000);
        lastActive = System.currentTimeMillis();
        String reqLine = readLine(in);
        if (reqLine == null || reqLine.length() == 0) return;
        String[] parts = reqLine.split(" ");
        String method = parts[0];
        String path = parts.length > 1 ? parts[1] : "/";
        int idx = path.indexOf('?');
        String query = idx >= 0 ? path.substring(idx + 1) : "";
        if (idx >= 0) path = path.substring(0, idx);

        int len = 0;
        String auth = "";
        String line;
        while ((line = readLine(in)) != null && line.length() > 0) {
            String low = line.toLowerCase(Locale.US);
            if (low.startsWith("content-length:")) {
                try {
                    len = Integer.parseInt(line.substring(15).trim());
                } catch (Throwable ignored) {
                }
            } else if (low.startsWith("authorization:")) {
                auth = line.substring(14).trim();
            }
        }
        // token 鉴权：设置了 token 后，/api 与 /v1 都必须带 Authorization 或 ?token=
        String need = apiToken();
        if ("OPTIONS".equals(method)) {
            reply(out, 204, "No Content", "text/plain", "", false);
            return;
        }
        // 开了局域网却没设令牌，等于同网段谁都能调用模型、读写工作区。
        // 这种情况下直接拒绝，而不是默默放行：宁可用户先填一个令牌，也不留个敞开的口子。
        if (lanBound && need.length() == 0) {
            reply(out, 403, "Forbidden", "application/json",
                    "{\"error\":{\"code\":\"TOKEN_REQUIRED\",\"message\":\"已开启局域网访问，但令牌为空。"
                            + "请先到设置→本地接口填一个令牌，再连接。\"}}", true);
            return;
        }
        if (need.length() > 0) {
            String got = auth.startsWith("Bearer ") ? auth.substring(7).trim() : auth;
            if (got.length() == 0 && query.length() > 0) {
                for (String kv : query.split("&")) {
                    if (kv.startsWith("token=")) got = kv.substring(6);
                }
            }
            // 用恒定时间比较：普通 equals 会在第一个不同的字符处返回，局域网里理论上能被逐字节试出来
            if (!java.security.MessageDigest.isEqual(
                    need.getBytes(Charset.forName("UTF-8")), got.getBytes(Charset.forName("UTF-8")))) {
                reply(out, 401, "Unauthorized", "application/json",
                        "{\"error\":{\"code\":\"UNAUTHORIZED\",\"message\":\"token 不正确\"}}", false);
                return;
            }
        }
        String body = "";
        if (len > 0) {
            if (len > 4 << 20) {
                reply(out, 413, "Payload Too Large", "application/json",
                        "{\"error\":{\"code\":\"TOO_LARGE\",\"message\":\"请求体超过 4MB\"}}", false);
                return;
            }
            byte[] buf = new byte[len];
            int got = 0;
            while (got < buf.length) {
                int n = in.read(buf, got, buf.length - got);
                if (n <= 0) break;
                got += n;
            }
            body = new String(buf, 0, got, Charset.forName("UTF-8"));
        }
        App.append("debug_http.txt", "[HTTP] " + method + " " + path + " " + len + "B");

        if ("OPTIONS".equals(method)) {
            reply(out, 204, "No Content", "application/json", "", false);
            return;
        }
        if ("GET".equals(method) && "/".equals(path)) {
            reply(out, 200, "OK", "application/json",
                    "{\"ok\":true,\"service\":\"AI Coder local\",\"model\":\"" + esc(llm.modelName())
                            + "\",\"endpoints\":[\"/api/tags\",\"/api/chat\",\"/api/generate\",\"/v1/models\",\"/v1/chat/completions\"]}", false);
            return;
        }
        if ("GET".equals(method) && "/api/version".equals(path)) {
            reply(out, 200, "OK", "application/json", "{\"version\":\"ai-coder-local\"}", false);
            return;
        }
        if ("GET".equals(method) && ("/api/tags".equals(path) || "/v1/models".equals(path))) {
            String models = modelListJson("/api/tags".equals(path));
            reply(out, 200, "OK", "application/json", models, false);
            return;
        }
        if ("POST".equals(method) && ("/api/chat".equals(path) || "/v1/chat/completions".equals(path))) {
            boolean openai = path.startsWith("/v1/");
            String sys = Json.str(body, "system");
            String user = messagesText(body);
            if (user == null || user.trim().length() == 0) {
                reply(out, 400, "Bad Request", "application/json", "{\"error\":\"messages 里没有内容\"}", false);
                return;
            }
            boolean stream = Json.bool(body, "stream", query.contains("stream=true"));
            int maxTok = Json.intOf(body, "num_predict", Json.intOf(body, "max_tokens", 0));
            if (maxTok <= 0) maxTok = new Tuning(new Prefs(ctx), new DeviceProfile(ctx)).maxTokens();
            String answer;
            try {
                answer = llm.chat(sys, user, maxTok);
            } catch (ApiError e) {
                reply(out, e.status, "Error", "application/json",
                        "{\"error\":{\"code\":\"" + esc(e.code) + "\",\"message\":\"" + esc(e.getMessage()) + "\"}}", false);
                return;
            } catch (Throwable t) {
                reply(out, 500, "Internal Error", "application/json",
                        "{\"error\":{\"code\":\"GEN_FAIL\",\"message\":\"" + esc(String.valueOf(t.getMessage())) + "\"}}", false);
                return;
            }
            if (answer == null) {
                reply(out, 503, "Service Unavailable", "application/json",
                        "{\"error\":\"模型忙或没加载成功，稍后再试\"}", false);
                return;
            }
            String model = esc(llm.modelName());
            if (openai) {
                String payload = "{\"id\":\"chatcmpl-local\",\"object\":\"chat.completion\",\"model\":\"" + model
                        + "\",\"choices\":[{\"index\":0,\"message\":{\"role\":\"assistant\",\"content\":\"" + esc(answer)
                        + "\"},\"finish_reason\":\"stop\"}]}";
                reply(out, 200, "OK", "application/json", payload, stream);
            } else if ("/api/chat".equals(path)) {
                String head = "{\"model\":\"" + model + "\",\"created_at\":\"now\",\"message\":{\"role\":\"assistant\",\"content\":\""
                        + esc(answer) + "\"},\"done\":true}";
                reply(out, 200, "OK", "application/json", head, stream);
            } else {
                reply(out, 200, "OK", "application/json",
                        "{\"model\":\"" + model + "\",\"response\":\"" + esc(answer) + "\",\"done\":true}", stream);
            }
            return;
        }
        if ("POST".equals(method) && "/api/generate".equals(path)) {
            String prompt = Json.str(body, "prompt");
            if (prompt == null || prompt.trim().length() == 0) {
                reply(out, 400, "Bad Request", "application/json", "{\"error\":\"prompt 为空\"}", false);
                return;
            }
            int maxTok = Json.intOf(body, "num_predict", 0);
            if (maxTok <= 0) maxTok = new Tuning(new Prefs(ctx), new DeviceProfile(ctx)).maxTokens();
            String answer;
            try {
                answer = llm.chat("", prompt, maxTok);
            } catch (ApiError e) {
                reply(out, e.status, "Error", "application/json",
                        "{\"error\":{\"code\":\"" + esc(e.code) + "\",\"message\":\"" + esc(e.getMessage()) + "\"}}", false);
                return;
            } catch (Throwable t) {
                reply(out, 500, "Internal Error", "application/json",
                        "{\"error\":{\"code\":\"GEN_FAIL\",\"message\":\"" + esc(String.valueOf(t.getMessage())) + "\"}}", false);
                return;
            }
            reply(out, 200, "OK", "application/json",
                    "{\"model\":\"" + esc(llm.modelName()) + "\",\"response\":\"" + esc(answer)
                            + "\",\"done\":true}", Json.bool(body, "stream", false));
            return;
        }
        reply(out, 404, "Not Found", "application/json",
                "{\"error\":\"unknown endpoint\",\"path\":\"" + esc(path) + "\"}", false);
    }

    /** 把 chat 请求里的 messages 拼成「用户视角」的一段文本，system 单独抽出来。 */
    private static String messagesText(String body) {
        StringBuilder sb = new StringBuilder();
        int at = 0;
        while (true) {
            int i = body.indexOf("\"content\"", at);
            if (i < 0) break;
            int q1 = body.indexOf('"', i + 9);
            if (q1 < 0) break;
            int q2 = findStringEnd(body, q1 + 1);
            if (q2 < 0) break;
            String val = unescape(body.substring(q1 + 1, q2));
            if (val.trim().length() > 0) {
                if (sb.length() > 0) sb.append("\n");
                sb.append(val);
            }
            at = q2 + 1;
        }
        return sb.toString();
    }

    private static int findStringEnd(String s, int from) {
        boolean esc = false;
        for (int i = from; i < s.length(); i++) {
            char c = s.charAt(i);
            if (esc) {
                esc = false;
            } else if (c == '\\') {
                esc = true;
            } else if (c == '"') {
                return i;
            }
        }
        return -1;
    }

    private static String unescape(String s) {
        StringBuilder sb = new StringBuilder();
        for (int i = 0; i < s.length(); i++) {
            char c = s.charAt(i);
            if (c != '\\' || i + 1 >= s.length()) {
                sb.append(c);
                continue;
            }
            char n = s.charAt(i + 1);
            if (n == 'n') sb.append('\n');
            else if (n == 't') sb.append('\t');
            else if (n == 'r') sb.append('\r');
            else if (n == '"') sb.append('"');
            else if (n == '\\') sb.append('\\');
            else if (n == 'u' && i + 5 < s.length()) {
                try {
                    sb.append((char) Integer.parseInt(s.substring(i + 2, i + 6), 16));
                    i += 4;
                } catch (Throwable t) {
                    sb.append(n);
                }
            } else sb.append(n);
            i++;
        }
        return sb.toString();
    }

    private String modelListJson(boolean ollama) {
        // 只列「能对话的主权重」：投影器、向量模型、whisper 不是 chat 模型，
        // 列出来会让 Ollama 客户端以为能拉起来用，实际一调就报错。
        List<String> names = new ArrayList<String>();
        String cur = llm.modelName();
        if (cur != null && cur.length() > 0) names.add(stripGguf(cur));
        File dir = new File(ctx.getFilesDir(), "models");
        File[] fs = dir.listFiles();
        if (fs != null) {
            for (File f : fs) {
                String n = f.getName().toLowerCase(Locale.US);
                if (!n.endsWith(".gguf")) continue;
                if (n.contains("mmproj") || n.contains("embed") || n.contains("bge")
                        || n.contains("gte") || n.contains("m3e") || n.contains("text2vec")) continue;
                String base = stripGguf(f.getName());
                if (!names.contains(base)) names.add(base);
            }
        }
        StringBuilder sb = new StringBuilder();
        if (ollama) sb.append("{\"models\":[");
        else sb.append("{\"object\":\"list\",\"data\":[");
        for (int i = 0; i < names.size(); i++) {
            if (i > 0) sb.append(',');
            if (ollama) {
                sb.append("{\"name\":\"").append(esc(names.get(i)))
                        .append("\",\"model\":\"").append(esc(names.get(i)))
                        .append("\",\"modified_at\":\"now\",\"size\":0,\"details\":{\"family\":\"gguf\"}}");
            } else {
                sb.append("{\"id\":\"").append(esc(names.get(i)))
                        .append("\",\"object\":\"model\",\"owned_by\":\"local\"}");
            }
        }
        sb.append(ollama ? "]}" : "]}");
        return sb.toString();
    }

    private static String stripGguf(String n) {
        return n.toLowerCase(Locale.US).endsWith(".gguf") ? n.substring(0, n.length() - 5) : n;
    }

    private void reply(OutputStream out, int code, String reason, String type, String body, boolean stream)
            throws Exception {
        byte[] b = body.getBytes(Charset.forName("UTF-8"));
        StringBuilder h = new StringBuilder();
        h.append("HTTP/1.1 ").append(code).append(' ').append(reason).append("\r\n");
        h.append("Content-Type: ").append(type).append("; charset=utf-8\r\n");
        h.append("Access-Control-Allow-Origin: *\r\n");
        h.append("Access-Control-Allow-Headers: *\r\n");
        h.append("Connection: close\r\n");
        if (stream) {
            // Ollama 客户端认 ndjson：即使一次性给全，也要每一行是完整 JSON
            h.append("Transfer-Encoding: chunked\r\n\r\n");
            out.write(h.toString().getBytes(Charset.forName("UTF-8")));
            writeChunk(out, b);
            out.write("0\r\n\r\n".getBytes(Charset.forName("UTF-8")));
        } else {
            h.append("Content-Length: ").append(b.length).append("\r\n\r\n");
            out.write(h.toString().getBytes(Charset.forName("UTF-8")));
            out.write(b);
        }
        out.flush();
    }

    private static void writeChunk(OutputStream out, byte[] b) throws Exception {
        String size = Integer.toHexString(b.length);
        out.write((size + "\r\n").getBytes(Charset.forName("UTF-8")));
        out.write(b);
        out.write("\r\n".getBytes(Charset.forName("UTF-8")));
    }

    private static String readLine(InputStream in) throws Exception {
        ByteArrayOutputStream b = new ByteArrayOutputStream();
        int c;
        while ((c = in.read()) >= 0) {
            if (c == '\n') break;
            if (c != '\r') b.write(c);
            // 单行头部必须有长度上限：开了局域网以后，只要有人发一条不带换行的超长请求，
            // 这行就会一直往内存里堆，直到把 App 撑死。
            if (b.size() > 8192) break;
        }
        if (c < 0 && b.size() == 0) return null;
        return new String(b.toByteArray(), Charset.forName("UTF-8"));
    }

    static String esc(String s) {
        if (s == null) return "";
        StringBuilder sb = new StringBuilder();
        for (int i = 0; i < s.length(); i++) {
            char c = s.charAt(i);
            if (c == '"' || c == '\\') sb.append('\\').append(c);
            else if (c == '\n') sb.append("\\n");
            else if (c == '\r') sb.append("\\r");
            else if (c == '\t') sb.append("\\t");
            else if (c < 0x20) sb.append(' ');
            else sb.append(c);
        }
        return sb.toString();
    }

    /** 极简 JSON 取值：足够读协议层字段，不引入额外依赖。 */
    static final class Json {
        static String str(String body, String key) {
            int i = body.indexOf("\"" + key + "\"");
            if (i < 0) return null;
            int colon = body.indexOf(':', i + key.length() + 2);
            if (colon < 0) return null;
            int q1 = body.indexOf('"', colon);
            if (q1 < 0) return null;
            int q2 = findStringEnd(body, q1 + 1);
            if (q2 < 0) return null;
            return unescape(body.substring(q1 + 1, q2));
        }

        static int intOf(String body, String key, int def) {
            int i = body.indexOf("\"" + key + "\"");
            if (i < 0) return def;
            int colon = body.indexOf(':', i + key.length() + 2);
            if (colon < 0) return def;
            int j = colon + 1;
            while (j < body.length() && (body.charAt(j) == ' ' || body.charAt(j) == '"')) j++;
            int k = j;
            while (k < body.length() && (Character.isDigit(body.charAt(k)) || body.charAt(k) == '-')) k++;
            try {
                return Integer.parseInt(body.substring(j, k));
            } catch (Throwable t) {
                return def;
            }
        }

        static boolean bool(String body, String key, boolean def) {
            int i = body.indexOf("\"" + key + "\"");
            if (i < 0) return def;
            int colon = body.indexOf(':', i + key.length() + 2);
            if (colon < 0) return def;
            String tail = body.substring(colon + 1, Math.min(body.length(), colon + 12));
            if (tail.contains("true")) return true;
            if (tail.contains("false")) return false;
            return def;
        }
    }
}
