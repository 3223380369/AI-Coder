package com.codeagent.local;

import android.content.Context;
import android.graphics.Bitmap;
import android.graphics.BitmapFactory;
import android.net.Uri;
import android.util.DisplayMetrics;

import java.io.BufferedReader;
import java.io.ByteArrayInputStream;
import java.io.ByteArrayOutputStream;
import java.io.File;
import java.io.FileInputStream;
import java.io.FileOutputStream;
import java.io.InputStream;
import java.io.InputStreamReader;
import java.io.OutputStream;
import java.net.HttpURLConnection;
import java.net.InetSocketAddress;
import java.net.Socket;
import java.net.SocketTimeoutException;
import java.net.URL;
import java.nio.charset.Charset;
import java.util.List;
import java.util.Map;
import java.util.regex.Matcher;
import java.util.regex.Pattern;
import java.util.zip.GZIPInputStream;

import javax.net.ssl.SSLSocket;
import javax.net.ssl.SSLSocketFactory;

public final class Util {

    public static final String UA = "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 "
            + "(KHTML, like Gecko) Chrome/122.0.0.0 Safari/537.36";

    // 少数站点按 UA 分派页面：拿桌面 UA 去请求手机版（m.so.com）会被当异常访问，
    // 回一个几千字节的反爬页，一条结果都解不出来。这类站点单独用手机 UA。
    public static final String UA_MOBILE = "Mozilla/5.0 (Linux; Android 14; Pixel 7) AppleWebKit/537.36 "
            + "(KHTML, like Gecko) Chrome/122.0.0.0 Mobile Safari/537.36";

    private Util() {
    }

    public static int dp(Context c, float v) {
        if (c == null) return (int) v;
        DisplayMetrics dm = c.getResources().getDisplayMetrics();
        return (int) (v * dm.density + 0.5f);
    }

    public static String humanSize(long bytes) {
        if (bytes < 1024) return bytes + " B";
        if (bytes < 1024L * 1024L) return String.format(java.util.Locale.US, "%.1f KB", bytes / 1024.0);
        if (bytes < 1024L * 1024L * 1024L) return String.format(java.util.Locale.US, "%.1f MB", bytes / 1048576.0);
        return String.format(java.util.Locale.US, "%.2f GB", bytes / 1073741824.0);
    }

    /** 下载目录下的「AI码匠」子目录：出图/出音乐除了留在工作区，也在这里放一份，文件管理器和相册能直接看到。 */
    public static File publicOutDir() {
        File base = android.os.Environment.getExternalStoragePublicDirectory(
                android.os.Environment.DIRECTORY_DOWNLOADS);
        File dir = new File(base, "AI码匠");
        if (!dir.exists()) dir.mkdirs();
        return dir;
    }

    /**
     * 把工作区里的产物另存到手机公共目录，返回给人看的落地位置（如 {@code Music/AI码匠/音乐_x.wav}）；
     * 失败返回空串，不能影响主流程。
     *
     * <p>为什么不能直接 File 写公共目录：Android 10 起是分区存储，App 拿
     * {@code /storage/emulated/0/Music} 这种路径直接 new FileOutputStream 会 EACCES
     * （真机 Android 17 上必然失败，日志里只有一行 [导出失败]，用户端表现为
     * 「生成完了但手机文件夹里找不到」）。API 29+ 必须走 MediaStore 插入，
     * 这样相册、音乐播放器、文件管理器都能立刻看到，也不用申请任何存储权限。</p>
     */
    public static String exportPublic(File src) {
        if (src == null || !src.isFile()) return "";
        String name = src.getName();
        String lower = name.toLowerCase(java.util.Locale.US);
        String mime = lower.endsWith(".wav") ? "audio/wav"
                : (lower.endsWith(".mp3") ? "audio/mpeg"
                : (lower.endsWith(".m4a") || lower.endsWith(".aac") ? "audio/mp4"
                : (lower.endsWith(".png") ? "image/png"
                : (lower.endsWith(".jpg") || lower.endsWith(".jpeg") ? "image/jpeg"
                : (lower.endsWith(".webp") ? "image/webp"
                : (lower.endsWith(".mp4") ? "video/mp4" : "application/octet-stream"))))));
        if (android.os.Build.VERSION.SDK_INT >= 29) {
            try {
                String p = exportViaMediaStore(src, name, mime);
                if (p.length() > 0) return p;
            } catch (Throwable t) {
                App.append("debug_pipeline.txt", "[导出失败·MediaStore] " + name + "：" + t);
            }
        }
        // 老系统（API 28 及以下）才允许直接往公共目录写文件
        try {
            File dir = publicOutDir();
            if (!dir.isDirectory()) return "";
            File dst = new File(dir, name);
            java.io.InputStream in = new FileInputStream(src);
            java.io.OutputStream out = new FileOutputStream(dst);
            try {
                byte[] buf = new byte[64 * 1024];
                int n;
                while ((n = in.read(buf)) > 0) out.write(buf, 0, n);
                out.flush();
            } finally {
                try { in.close(); } catch (Throwable ignored) { }
                try { out.close(); } catch (Throwable ignored) { }
            }
            try {
                android.media.MediaScannerConnection.scanFile(App.ctx(),
                        new String[]{dst.getAbsolutePath()}, null, null);
            } catch (Throwable ignored) {
            }
            return dst.getAbsolutePath();
        } catch (Throwable t) {
            App.append("debug_pipeline.txt", "[导出失败] " + name + " → 公共目录：" + t);
            return "";
        }
    }

    /** MediaStore 插入：按类型进相册 / 音乐 / 视频 / 下载，统一放在「AI码匠」子目录里。 */
    private static String exportViaMediaStore(File src, String name, String mime) throws Exception {
        android.content.Context c = App.ctx();
        if (c == null) return "";
        android.content.ContentResolver cr = c.getContentResolver();
        android.net.Uri coll;
        String rel;
        if (mime.startsWith("image/")) {
            coll = android.provider.MediaStore.Images.Media.getContentUri(
                    android.provider.MediaStore.VOLUME_EXTERNAL_PRIMARY);
            rel = android.os.Environment.DIRECTORY_PICTURES + "/AI码匠";
        } else if (mime.startsWith("audio/")) {
            coll = android.provider.MediaStore.Audio.Media.getContentUri(
                    android.provider.MediaStore.VOLUME_EXTERNAL_PRIMARY);
            rel = android.os.Environment.DIRECTORY_MUSIC + "/AI码匠";
        } else if (mime.startsWith("video/")) {
            coll = android.provider.MediaStore.Video.Media.getContentUri(
                    android.provider.MediaStore.VOLUME_EXTERNAL_PRIMARY);
            rel = android.os.Environment.DIRECTORY_MOVIES + "/AI码匠";
        } else {
            coll = android.provider.MediaStore.Downloads.getContentUri(
                    android.provider.MediaStore.VOLUME_EXTERNAL_PRIMARY);
            rel = android.os.Environment.DIRECTORY_DOWNLOADS + "/AI码匠";
        }
        long size = src.length();
        // 幂等：同一份产物可能被多处导出（引擎内部一次、工具回执一次），
        // 以前每次 insert 都会让系统再存一份「… (1).png」，相册里堆重复图。
        // 先按 文件名 + 目录 + 体积 查一遍，命中就直接复用已有记录。
        try {
            // RELATIVE_PATH 在 MediaStore 里存的是带尾斜杠的「Pictures/AI码匠/」，
            // 拿不带斜杠的值精确匹配永远查不到，重复导出的坑就是这么来的：一律用 LIKE。
            String sel = android.provider.MediaStore.MediaColumns.DISPLAY_NAME + "=? AND "
                    + android.provider.MediaStore.MediaColumns.RELATIVE_PATH + " LIKE ? AND "
                    + android.provider.MediaStore.MediaColumns.SIZE + "=?";
            android.database.Cursor cur = cr.query(coll,
                    new String[]{android.provider.MediaStore.MediaColumns._ID},
                    sel, new String[]{name, rel + "%", String.valueOf(size)}, null);
            if (cur != null) {
                boolean hit = cur.moveToFirst();
                try { cur.close(); } catch (Throwable ignored) { }
                if (hit) return rel + "/" + name;
            }
        } catch (Throwable ignored) {
        }
        android.content.ContentValues cv = new android.content.ContentValues();
        cv.put(android.provider.MediaStore.MediaColumns.DISPLAY_NAME, name);
        cv.put(android.provider.MediaStore.MediaColumns.MIME_TYPE, mime);
        cv.put(android.provider.MediaStore.MediaColumns.RELATIVE_PATH, rel);
        // 先标记 pending，写完再取消：否则相册/播放器可能读到半截文件
        cv.put(android.provider.MediaStore.MediaColumns.IS_PENDING, 1);
        android.net.Uri uri = cr.insert(coll, cv);
        if (uri == null) return "";
        java.io.OutputStream os = null;
        try {
            os = cr.openOutputStream(uri);
            if (os == null) throw new java.io.IOException("openOutputStream 返回空");
            java.io.InputStream in = new FileInputStream(src);
            try {
                byte[] buf = new byte[64 * 1024];
                int n;
                while ((n = in.read(buf)) > 0) os.write(buf, 0, n);
                os.flush();
            } finally {
                try { in.close(); } catch (Throwable ignored) { }
            }
        } catch (Throwable t) {
            try { cr.delete(uri, null, null); } catch (Throwable ignored) { }
            throw t;
        } finally {
            try { if (os != null) os.close(); } catch (Throwable ignored) { }
        }
        android.content.ContentValues done = new android.content.ContentValues();
        done.put(android.provider.MediaStore.MediaColumns.IS_PENDING, 0);
        cr.update(uri, done, null, null);
        return rel + "/" + name;
    }

    /**
     * 按文件名判断这是不是「不属于对话」的模型：音乐 / 出图 / 语音 / 向量。
     * 是就回它该去的槽位键，真对话模型回 null。能力卡、设为主模型、真正加载前都用这一份判断，
     * 免得三处规则各写一套、口径不一致。
     */
    public static String mediaSlotOf(String pathOrName) {
        String lower = (pathOrName == null ? "" : pathOrName).toLowerCase(java.util.Locale.ROOT);
        if (lower.isEmpty()) return null;
        // OCR 要排在音乐/出图之前：PaddleOCR-VL 这类名字里同时带 ocr 和别的词，
        // 先让专用族名抢到，免得被后面的宽词误吞。
        if (ModelDetect.looksOcr(lower)) {
            return lower.contains("mmproj") ? Prefs.K_OCR_MMPROJ : Prefs.K_OCR_MODEL;
        }
        if (lower.contains("stable-audio") || lower.contains("stable_audio") || lower.contains("musicgen")
                || lower.contains("ace-step") || lower.contains("acestep")
                || lower.contains("yue2") || lower.contains("music3")
                || lower.contains("minimax-music") || lower.contains("minimax_music")
                || lower.contains("heartmula") || lower.startsWith("music-")) {
            return "music_local_model";
        }
        if (lower.contains("stable-diffusion") || lower.startsWith("sd-") || lower.contains("sdxl")
                || lower.contains("flux") || lower.contains("z-image") || lower.contains("zimage")
                || lower.contains("vae") || lower.contains("ae.safetensors")) {
            return "image_local_model";
        }
        if (lower.contains("whisper") || (lower.contains("ggml-") && lower.contains("turbo"))) {
            return Prefs.K_ASR_MODEL;
        }
        if (lower.contains("bge-") || lower.contains("embedding") || lower.contains("reranker")
                || lower.contains("embed")) {
            return Prefs.K_EMBED_MODEL;
        }
        return null;
    }

    /** 槽位的中文名，用于提示文案。 */
    public static String mediaSlotLabel(String key) {
        if ("music_local_model".equals(key)) return "音乐模型";
        if ("image_local_model".equals(key)) return "出图模型";
        if (Prefs.K_ASR_MODEL.equals(key)) return "语音转写模型";
        if (Prefs.K_EMBED_MODEL.equals(key)) return "向量模型";
        if (Prefs.K_OCR_MODEL.equals(key)) return "识别模型（OCR）";
        if (Prefs.K_OCR_MMPROJ.equals(key)) return "OCR 投影器";
        return "槽位模型";
    }

    public static String truncate(String s, int max) {
        if (s == null) return "";
        if (s.length() <= max) return s;
        return s.substring(0, max) + "\n…（已截断）";
    }

    // ---------------------------------------------------------------- file io

    public static String readText(File f) {
        if (f == null || !f.exists()) return "";
        try (FileInputStream in = new FileInputStream(f)) {
            ByteArrayOutputStream bos = new ByteArrayOutputStream();
            byte[] buf = new byte[8192];
            int n;
            while ((n = in.read(buf)) > 0) bos.write(buf, 0, n);
            return new String(bos.toByteArray(), Charset.forName("UTF-8"));
        } catch (Throwable t) {
            return "";
        }
    }

    public static boolean writeText(File f, String text) {
        try {
            File p = f.getParentFile();
            if (p != null && !p.exists()) p.mkdirs();
            try (FileOutputStream out = new FileOutputStream(f)) {
                out.write(text.getBytes(Charset.forName("UTF-8")));
                out.flush();
            }
            return true;
        } catch (Throwable t) {
            return false;
        }
    }

    // ------------------------------------------------------------------ 代理
    // 手机网络把绝大多数域名掐断时，唯一自救办法是走代理（Clash/v2ray 的本地 HTTP 口）。
    // 这里自己实现最小可用的一套：普通请求走 java.net.Proxy；手写 socket 那条路走 CONNECT 隧道。
    private static volatile String proxyHost = "";
    private static volatile int proxyPort = 0;

    public static void configureProxy(String hp) {
        proxyHost = "";
        proxyPort = 0;
        if (hp == null) return;
        String s = hp.trim();
        if (s.length() == 0) return;
        s = s.replace("http://", "").replace("https://", "").replace("socks5://", "").replace("socks://", "");
        int i = s.lastIndexOf(':');
        if (i <= 0) return;
        try {
            String h = s.substring(0, i).trim();
            int p = Integer.parseInt(s.substring(i + 1).trim());
            if (h.length() > 0 && p > 0 && p < 65536) {
                proxyHost = h;
                proxyPort = p;
            }
        } catch (Throwable ignored) {
        }
    }

    public static boolean proxyOn() {
        return proxyHost.length() > 0 && proxyPort > 0;
    }

    /**
     * 统一的「按当前代理设置打开连接」：配了代理就走代理。
     * 以前只有抓网页那条线看代理，云端接口（RemoteClient）永远是直连，
     * 用户开了 Clash 也照样连不上，看着像「云端模型坏了」。
     */
    public static java.net.URLConnection open(URL url) throws Exception {
        if (proxyOn()) {
            java.net.Proxy pr = new java.net.Proxy(java.net.Proxy.Type.HTTP,
                    new InetSocketAddress(proxyHost, proxyPort));
            return url.openConnection(pr);
        }
        return url.openConnection();
    }

    /** 自动探测本机常见代理口（Clash/v2ray 默认 7890/7891/10808…），探到就返回 "host:port"。 */
    public static String detectProxy() {
        int[] ports = {7890, 7891, 7892, 1080, 10808, 10809, 8080, 8888, 2080};
        for (int p : ports) {
            try {
                Socket s = new Socket();
                s.connect(new InetSocketAddress("127.0.0.1", p), 700);
                s.close();
                return "127.0.0.1:" + p;
            } catch (Throwable ignored) {
            }
        }
        return "";
    }

    public static String proxyDesc() {
        return proxyOn() ? (proxyHost + ":" + proxyPort) : "";
    }

    /** 开一个到目标的 socket：配了代理就先对代理发 CONNECT 建隧道。 */
    private static Socket openRaw(String host, int port, int timeoutMs) throws Exception {
        if (!proxyOn()) {
            Socket s = new Socket();
            s.connect(new InetSocketAddress(host, port), timeoutMs);
            return s;
        }
        Socket s = new Socket();
        s.connect(new InetSocketAddress(proxyHost, proxyPort), timeoutMs);
        s.setSoTimeout(timeoutMs);
        String req = "CONNECT " + host + ":" + port + " HTTP/1.1\r\n"
                + "Host: " + host + ":" + port + "\r\n\r\n";
        OutputStream os = s.getOutputStream();
        os.write(req.getBytes(Charset.forName("UTF-8")));
        os.flush();
        // 读代理回的第一行：HTTP/1.1 200 Connection established
        StringBuilder head = new StringBuilder();
        InputStream is = s.getInputStream();
        int c;
        while ((c = is.read()) >= 0) {
            head.append((char) c);
            if (head.length() >= 4 && head.substring(head.length() - 4).equals("\r\n\r\n")) break;
            if (head.length() > 400) break;
        }
        if (!head.toString().startsWith("HTTP/1.1 200") && !head.toString().startsWith("HTTP/1.0 200")) {
            try {
                s.close();
            } catch (Throwable ignored) {
            }
            throw new java.net.ConnectException("代理拒绝 CONNECT：" + Util.truncate(head.toString(), 80));
        }
        return s;
    }

    // ------------------------------------------------------------------ http

    // 站点熔断表：手机网络常把某些域名（非 Bing）的 TLS 全部掐断，表现是
    // SSLHandshakeException / 连接超时，每次都要白等 10 秒。某个域名一旦失败，
    // 5 分钟内不再尝试，把时间省给还能通的站点。熔断纯属“本轮运行时”状态，
    // 手机网络恢复（或换网络）后自动过期，不会永久封死。
    private static final java.util.concurrent.ConcurrentHashMap<String, Long> DEAD_HOSTS =
            new java.util.concurrent.ConcurrentHashMap<String, Long>();
    private static final long DEAD_COOLDOWN_MS = 5 * 60 * 1000L;

    public static String hostOf(String url) {
        try {
            return new URL(url).getHost().toLowerCase(java.util.Locale.US);
        } catch (Throwable t) {
            return "";
        }
    }

    public static boolean hostDead(String url) {
        String h = hostOf(url);
        if (h.length() == 0) return false;
        Long t = DEAD_HOSTS.get(h);
        if (t == null) return false;
        if (System.currentTimeMillis() - t > DEAD_COOLDOWN_MS) {
            DEAD_HOSTS.remove(h);
            return false;
        }
        return true;
    }

    public static void markHostDead(String url) {
        String h = hostOf(url);
        if (h.length() == 0) return;
        DEAD_HOSTS.put(h, System.currentTimeMillis());
    }

    /** 诊断要把每条都真测一遍：先清空熔断表，否则会看到一堆「通 0 字 0ms」的假结果。 */
    public static void clearDead() {
        DEAD_HOSTS.clear();
    }

    public static int deadHostCount() {
        long now = System.currentTimeMillis();
        int n = 0;
        for (Long t : DEAD_HOSTS.values()) if (now - t <= DEAD_COOLDOWN_MS) n++;
        return n;
    }

    public static String httpGet(String url, Map<String, String> headers, int timeoutMs, int maxBytes)
            throws Exception {
        if (hostDead(url)) return null;
        return httpRequest(url, "GET", headers, null, timeoutMs, maxBytes, false);
    }

    /**
     * 抓公网网页专用：连接是自动跟随跳转的，公网域名可以 302 到 127.0.0.1，
     * 所以拿到响应后要用最终地址再过一遍闸门，被拦就当作抓不到。
     */
    public static String httpGetChecked(String url, Map<String, String> headers, int timeoutMs, int maxBytes)
            throws Exception {
        if (hostDead(url)) return null;
        return httpRequest(url, "GET", headers, null, timeoutMs, maxBytes, true);
    }

    /**
     * 用 DNS-over-HTTPS 把域名解析成真实 IP。
     *
     * 有些手机（含本地「预测 DNS」和运营商拦截）会把域名解析到 198.18.x.x 这类假地址，
     * 连过去直接 connection closed，表现就是 SSLHandshakeException —— 明明电脑能打开。
     * 走 DoH 绕开系统 DNS，才能拿到真地址。
     */
    public static String dohResolve(String host) {
        if (host == null || host.length() == 0) return null;
        String[] urls = {
                "https://dns.alidns.com/resolve?name=" + urlEncode(host) + "&type=A",
                "https://1.1.1.1/dns-query?name=" + urlEncode(host) + "&type=A",
                "https://dns.google/resolve?name=" + urlEncode(host) + "&type=A",
        };
        for (String u : urls) {
            try {
                Map<String, String> h = new java.util.HashMap<String, String>();
                h.put("Accept", "application/dns-json");
                String body = httpGet(u, h, 8000, 65536);
                if (body == null) continue;
                // 阿里 DoH 的格式是 {"type":1,"data":"151.101.0.223"}，Cloudflare/Google 是 {"ip":"…"}
                Matcher m = Pattern.compile("\"ip\"\\s*:\\s*\"([0-9a-fA-F.:]+)\"").matcher(body);
                if (m.find()) return m.group(1);
                Matcher m2 = Pattern.compile("\"data\"\\s*:\\s*\"(\\d{1,3}\\.\\d{1,3}\\.\\d{1,3}\\.\\d{1,3})\"")
                        .matcher(body);
                if (m2.find()) return m2.group(1);
            } catch (Throwable ignored) {
            }
        }
        return null;
    }

    /**
     * 先自己解析出 IP，再用这个 IP 建 TLS 连接，SNI 仍然填真实域名。
     * 系统 DNS 被污染 / 被劫持时，这是唯一还能抓到正文的路。
     */
    public static String httpGetPinned(String urlStr, String ip, Map<String, String> headers,
                                       int timeoutMs, int maxBytes) throws Exception {
        if (hostDead(urlStr)) return null;
        try {
            return pinned(urlStr, ip, headers, timeoutMs, maxBytes);
        } catch (Exception e) {
            // TLS 被掐断 / 连接超时 → 判定这个域名在这段时间不可用
            if (e instanceof javax.net.ssl.SSLException || e instanceof SocketTimeoutException
                    || e instanceof java.net.ConnectException) {
                markHostDead(urlStr);
            }
            throw e;
        }
    }

    private static String pinned(String urlStr, String ip, Map<String, String> headers,
                                 int timeoutMs, int maxBytes) throws Exception {
        URL u = new URL(urlStr);
        String host = u.getHost();
        boolean https = "https".equalsIgnoreCase(u.getProtocol());
        int port = u.getPort() > 0 ? u.getPort() : (https ? 443 : 80);
        String path = u.getFile();
        if (path.length() == 0) path = "/";

        // 配了代理就走代理的 CONNECT 隧道（这时 ip 参数没意义，直接用域名）；
        // 没配代理才用「自己解析出的 IP + 真实 SNI」这条抢修路线。
        Socket raw = proxyOn() ? openRaw(host, port, timeoutMs) : new Socket();
        if (!proxyOn()) {
            raw.connect(new InetSocketAddress(ip, port), timeoutMs);
        }
        raw.setSoTimeout(timeoutMs);
        Socket sock = raw;
        if (https) {
            SSLSocketFactory f = (SSLSocketFactory) SSLSocketFactory.getDefault();
            SSLSocket s = (SSLSocket) f.createSocket(raw, host, port, true);
            s.setSoTimeout(timeoutMs);
            s.startHandshake();
            sock = s;
        }
        try {
            StringBuilder req = new StringBuilder();
            req.append("GET ").append(path).append(" HTTP/1.1\r\n");
            req.append("Host: ").append(host).append("\r\n");
            req.append("User-Agent: ").append(UA).append("\r\n");
            req.append("Accept: text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8\r\n");
            req.append("Accept-Language: zh-CN,zh;q=0.9,en;q=0.8\r\n");
            req.append("Accept-Encoding: gzip\r\n");
            req.append("Connection: close\r\n");
            if (headers != null) {
                for (Map.Entry<String, String> e : headers.entrySet()) {
                    req.append(e.getKey()).append(": ").append(e.getValue()).append("\r\n");
                }
            }
            req.append("\r\n");
            OutputStream os = sock.getOutputStream();
            os.write(req.toString().getBytes(Charset.forName("UTF-8")));
            os.flush();

            ByteArrayOutputStream bos = new ByteArrayOutputStream();
            InputStream is = sock.getInputStream();
            byte[] buf = new byte[8192];
            int n;
            int total = 0;
            int cap = maxBytes > 0 ? maxBytes : 1200000;
            while ((n = is.read(buf)) > 0) {
                bos.write(buf, 0, n);
                total += n;
                if (total >= cap) break;
            }
            byte[] all = bos.toByteArray();
            int he = indexOfHeaderEnd(all);
            if (he < 0) return "";
            String head = new String(all, 0, he, Charset.forName("ISO-8859-1"));
            int bodyStart = he + 4;
            boolean chunked = head.toLowerCase(java.util.Locale.US).contains("transfer-encoding: chunked");
            boolean gzip = head.toLowerCase(java.util.Locale.US).contains("content-encoding: gzip");
            String cs = "UTF-8";
            Matcher mc = Pattern.compile("(?i)charset=([^\\s;]+)").matcher(head);
            if (mc.find()) cs = mc.group(1).replace("\"", "").trim();
            byte[] body;
            if (bodyStart >= all.length) {
                body = new byte[0];
            } else if (chunked) {
                body = deChunk(all, bodyStart);
            } else {
                body = new byte[all.length - bodyStart];
                System.arraycopy(all, bodyStart, body, 0, body.length);
            }
            if (gzip && body.length > 0) {
                try {
                    GZIPInputStream gz = new GZIPInputStream(new ByteArrayInputStream(body));
                    ByteArrayOutputStream out = new ByteArrayOutputStream();
                    byte[] b2 = new byte[8192];
                    int n2;
                    while ((n2 = gz.read(b2)) > 0) out.write(b2, 0, n2);
                    body = out.toByteArray();
                } catch (Throwable ignored) {
                }
            }
            try {
                return new String(body, Charset.forName(cs));
            } catch (Throwable t) {
                return new String(body, Charset.forName("UTF-8"));
            }
        } finally {
            try {
                sock.close();
            } catch (Throwable ignored) {
            }
            try {
                raw.close();
            } catch (Throwable ignored) {
            }
        }
    }

    private static int indexOfHeaderEnd(byte[] b) {
        for (int i = 0; i + 3 < b.length; i++) {
            if (b[i] == 13 && b[i + 1] == 10 && b[i + 2] == 13 && b[i + 3] == 10) return i;
        }
        return -1;
    }

    private static byte[] deChunk(byte[] all, int start) {
        ByteArrayOutputStream out = new ByteArrayOutputStream();
        int p = start;
        while (p < all.length) {
            int lineEnd = -1;
            for (int i = p; i + 1 < all.length; i++) {
                if (all[i] == 13 && all[i + 1] == 10) {
                    lineEnd = i;
                    break;
                }
            }
            if (lineEnd < 0) break;
            String szLine = new String(all, p, lineEnd - p, Charset.forName("ISO-8859-1")).trim();
            int semi = szLine.indexOf(';');
            if (semi > 0) szLine = szLine.substring(0, semi);
            int sz;
            try {
                sz = Integer.parseInt(szLine.trim(), 16);
            } catch (Throwable t) {
                break;
            }
            p = lineEnd + 2;
            if (sz <= 0) break;
            int end = Math.min(p + sz, all.length);
            out.write(all, p, end - p);
            p = end + 2;
        }
        return out.toByteArray();
    }

    public static String httpPost(String url, Map<String, String> headers, String body,
                                  int timeoutMs, int maxBytes) throws Exception {
        return httpRequest(url, "POST", headers, body, timeoutMs, maxBytes, false);
    }

    private static String httpRequest(String urlStr, String method, Map<String, String> headers,
                                      String body, int timeoutMs, int maxBytes) throws Exception {
        return httpRequest(urlStr, method, headers, body, timeoutMs, maxBytes, false);
    }

    private static String httpRequest(String urlStr, String method, Map<String, String> headers,
                                      String body, int timeoutMs, int maxBytes,
                                      boolean guardRedirect) throws Exception {
        return httpRequest(urlStr, method, headers, body, timeoutMs, maxBytes, guardRedirect, 0);
    }

    /**
     * 抓网页这条线必须自己跟跳转，不能让 HttpURLConnection 先跟完再检查：
     * 以前是「先自动跳到内网、内容已经拿到手了，再回头发现落脚点被拦」——挡的是结果，不是请求。
     * 现在 guardRedirect 时禁掉自动跟随，每一跳先过闸门再发请求。
     */
    private static String httpRequest(String urlStr, String method, Map<String, String> headers,
                                      String body, int timeoutMs, int maxBytes,
                                      boolean guardRedirect, int hops) throws Exception {
        if (hostDead(urlStr)) return null;
        if (guardRedirect && hops == 0) {
            String blocked0 = Guard.checkRedirect(urlStr);
            if (blocked0 != null) return null;
        }
        HttpURLConnection conn = null;
        try {
            URL url = new URL(urlStr);
            if (proxyOn()) {
                java.net.Proxy pr = new java.net.Proxy(java.net.Proxy.Type.HTTP,
                        new InetSocketAddress(proxyHost, proxyPort));
                conn = (HttpURLConnection) url.openConnection(pr);
            } else {
                conn = (HttpURLConnection) url.openConnection();
            }
            conn.setConnectTimeout(timeoutMs);
            conn.setReadTimeout(timeoutMs);
            conn.setRequestMethod(method);
            conn.setInstanceFollowRedirects(!guardRedirect);
            conn.setRequestProperty("User-Agent", UA);
            conn.setRequestProperty("Accept-Language", "zh-CN,zh;q=0.9,en;q=0.8");
            conn.setRequestProperty("Accept-Encoding", "gzip");
            if (headers != null) {
                for (Map.Entry<String, String> e : headers.entrySet()) {
                    conn.setRequestProperty(e.getKey(), e.getValue());
                }
            }
            if (body != null) {
                conn.setDoOutput(true);
                byte[] b = body.getBytes(Charset.forName("UTF-8"));
                conn.setRequestProperty("Content-Length", String.valueOf(b.length));
                try (OutputStream os = conn.getOutputStream()) {
                    os.write(b);
                    os.flush();
                }
            }
            int code = conn.getResponseCode();
            // 手动跟跳转：每一跳先检查落脚点，再决定要不要发下一跳请求
            if (guardRedirect && code >= 300 && code < 400) {
                String loc = conn.getHeaderField("Location");
                if (loc != null && loc.trim().length() > 0) {
                    if (hops >= 5) throw new java.io.IOException("跳转层数超过 5 层，已停止");
                    String next;
                    try {
                        next = new URL(url, loc.trim()).toString();
                    } catch (Throwable t) {
                        throw new java.io.IOException("跳转地址无法解析：" + Util.truncate(loc, 120));
                    }
                    if (Guard.checkRedirect(next) != null) return null;
                    return httpRequest(next, method, headers, body, timeoutMs, maxBytes, true, hops + 1);
                }
            }
            // 跟随跳转后的真实落脚点必须再过一遍闸门：公网域名跳到 127.0.0.1 也能被挡住
            if (guardRedirect && conn.getURL() != null) {
                String blockedTo = Guard.checkRedirect(conn.getURL().toString());
                if (blockedTo != null) return null;
            }
            // 以前 404/403/429 的错误页照样当正文返回，长度够就进证据池。
            // 抓网页这条路（guardRedirect=true）必须按状态码判定，非 2xx 一律当抓不到。
            if (guardRedirect && (code < 200 || code >= 300)) {
                String why;
                try {
                    why = conn.getResponseMessage();
                } catch (Throwable t) {
                    why = "";
                }
                throw new java.io.IOException("HTTP " + code + (why == null || why.length() == 0 ? "" : " " + why));
            }
            InputStream is = (code >= 400) ? conn.getErrorStream() : conn.getInputStream();
            if (is == null) return "";
            String enc = conn.getContentEncoding();
            if (enc != null && enc.toLowerCase(java.util.Locale.US).contains("gzip")) is = new GZIPInputStream(is);
            ByteArrayOutputStream bos = new ByteArrayOutputStream();
            byte[] buf = new byte[8192];
            int n;
            int total = 0;
            while ((n = is.read(buf)) > 0) {
                bos.write(buf, 0, n);
                total += n;
                if (maxBytes > 0 && total >= maxBytes) break;
            }
            is.close();
            String ctype = conn.getContentType();
            String cs = "UTF-8";
            if (ctype != null) {
                Matcher m = Pattern.compile("charset=([^\\s;]+)").matcher(ctype.toLowerCase(java.util.Locale.US));
                if (m.find()) {
                    String cand = m.group(1).replace("\"", "").trim();
                    if (cand.length() > 0) cs = cand;
                }
            }
            String out;
            try {
                out = new String(bos.toByteArray(), Charset.forName(cs));
            } catch (Throwable t) {
                out = new String(bos.toByteArray(), Charset.forName("UTF-8"));
            }
            return out;
        } catch (Exception e) {
            // 手机会掐断部分域名的 TLS：失败就记住，短时间内不再白等
            if (e instanceof javax.net.ssl.SSLException || e instanceof SocketTimeoutException
                    || e instanceof java.net.ConnectException || e instanceof java.net.UnknownHostException) {
                markHostDead(urlStr);
            }
            throw e;
        } finally {
            if (conn != null) {
                try {
                    conn.disconnect();
                } catch (Throwable ignored) {
                }
            }
        }
    }

    public static void download(String urlStr, File dest, Progress p) throws Exception {
        download(urlStr, dest, p, null);
    }

    /**
     * 返回实际写入的字节数；declared[0] 回填服务器声明的长度（没声明就是 -1）。
     * 调用方拿这两个数比对，才能判断「下完了」和「只下了一半」。
     */
    public static long download(String urlStr, File dest, Progress p, long[] declared) throws Exception {
        long written = 0;
        HttpURLConnection conn = null;
        try {
            URL url = new URL(urlStr);
            if (proxyOn()) {
                java.net.Proxy pr = new java.net.Proxy(java.net.Proxy.Type.HTTP,
                        new InetSocketAddress(proxyHost, proxyPort));
                conn = (HttpURLConnection) url.openConnection(pr);
            } else {
                conn = (HttpURLConnection) url.openConnection();
            }
            conn.setConnectTimeout(30000);
            conn.setReadTimeout(60000);
            conn.setInstanceFollowRedirects(true);
            conn.setRequestProperty("User-Agent", UA);
            conn.connect();
            int code = conn.getResponseCode();
            if (code >= 400) throw new Exception("HTTP " + code);
            long total = conn.getContentLength();
            if (declared != null && declared.length > 0) declared[0] = total;
            try (InputStream in = conn.getInputStream();
                 FileOutputStream out = new FileOutputStream(dest)) {
                byte[] buf = new byte[65536];
                int n;
                long done = 0;
                long last = 0;
                while ((n = in.read(buf)) > 0) {
                    out.write(buf, 0, n);
                    done += n;
                    long now = System.currentTimeMillis();
                    if (p != null && now - last > 300) {
                        last = now;
                        p.onProgress(done, total);
                    }
                }
                out.flush();
                written = done;
            }
        } finally {
            if (conn != null) {
                try {
                    conn.disconnect();
                } catch (Throwable ignored) {
                }
            }
        }
        return written;
    }

    public interface Progress {
        void onProgress(long done, long total);
    }

    // -------------------------------------------------------------- html text

    public static String htmlToText(String html) {
        if (html == null) return "";
        String s = html;
        try {
            s = s.replaceAll("(?is)<script[^>]*>.*?</script>", " ");
            s = s.replaceAll("(?is)<style[^>]*>.*?</style>", " ");
            s = s.replaceAll("(?is)<noscript[^>]*>.*?</noscript>", " ");
            s = s.replaceAll("(?is)<!--.*?-->", " ");
            s = s.replaceAll("(?i)<br\\s*/?>", "\n");
            s = s.replaceAll("(?i)</(p|div|li|tr|h1|h2|h3|h4|h5|h6|section|article|pre|blockquote)>", "\n");
            s = s.replaceAll("(?i)<(p|div|li|tr|h1|h2|h3|h4|h5|h6|section|article|pre|blockquote)[^>]*>", "\n");
            s = s.replaceAll("(?i)</t[dh]>", "\t");
            s = s.replaceAll("(?s)<[^>]+>", "");
            s = unescape(s);
            s = s.replace('\u00a0', ' ');
            s = s.replaceAll("[ \\t\\x0B\\f\\r]+", " ");
            s = s.replaceAll(" *\\n *", "\n");
            s = s.replaceAll("\\n{3,}", "\n\n");
            return s.trim();
        } catch (Throwable t) {
            return s;
        }
    }

    /**
     * 必应结果页的链接常常是 https://www.bing.com/ck/a?...&u=a1<base64url>… 这种跳转壳，
     * 不解码的话：① 所有结果被归一化成同一个 bing.com 域名，去重后只剩一条；
     * ② 抓页抓到的是必应跳转页而不是正文。这里把 u= 参数里的真实地址解出来。
     */
    public static String decodeBingRedirect(String url) {
        if (url == null) return "";
        if (!url.contains("bing.com/ck/a")) return url;
        try {
            Matcher m = Pattern.compile("[?&]u=a1([A-Za-z0-9_\\-]+)").matcher(url);
            if (!m.find()) return url;
            String b = m.group(1).replace('-', '+').replace('_', '/');
            int pad = (4 - b.length() % 4) % 4;
            for (int i = 0; i < pad; i++) b = b + "=";
            byte[] raw = android.util.Base64.decode(b, android.util.Base64.DEFAULT);
            String real = new String(raw, Charset.forName("UTF-8"));
            if (real.startsWith("http")) return real;
        } catch (Throwable ignored) {
        }
        return url;
    }

    public static String unescape(String s) {        if (s == null) return "";
        String r = s;
        r = r.replace("&nbsp;", " ").replace("&lt;", "<").replace("&gt;", ">")
                .replace("&quot;", "\"").replace("&apos;", "'").replace("&#39;", "'")
                .replace("&amp;", "&");
        try {
            Matcher m = Pattern.compile("&#(x?)([0-9a-fA-F]+);").matcher(r);
            StringBuffer sb = new StringBuffer();
            while (m.find()) {
                String v;
                try {
                    int cp = m.group(1).length() > 0
                            ? Integer.parseInt(m.group(2), 16)
                            : Integer.parseInt(m.group(2));
                    v = new String(Character.toChars(cp));
                } catch (Throwable t) {
                    v = "";
                }
                m.appendReplacement(sb, Matcher.quoteReplacement(v));
            }
            m.appendTail(sb);
            r = sb.toString();
        } catch (Throwable ignored) {
        }
        return r;
    }

    public static String urlEncode(String s) {
        try {
            return java.net.URLEncoder.encode(s, "UTF-8");
        } catch (Throwable t) {
            return s;
        }
    }

    public static List<String> listDir(File dir) {
        java.util.ArrayList<String> out = new java.util.ArrayList<>();
        File[] fs = dir == null ? null : dir.listFiles();
        if (fs == null) return out;
        java.util.Arrays.sort(fs, new java.util.Comparator<File>() {
            @Override
            public int compare(File a, File b) {
                if (a.isDirectory() != b.isDirectory()) return a.isDirectory() ? -1 : 1;
                return a.getName().compareToIgnoreCase(b.getName());
            }
        });
        for (File f : fs) out.add(f.getName() + (f.isDirectory() ? "/" : ""));
        return out;
    }

    public static String safeName(String name) {
        if (name == null) return "";
        String n = name.trim();
        n = n.replace('\\', '/');
        int i = n.lastIndexOf('/');
        if (i >= 0) n = n.substring(i + 1);
        n = n.replaceAll("[\\r\\n\\t]", "");
        n = n.replaceAll("[:*?\"<>|]", "_");
        if (n.equals(".") || n.equals("..")) n = "";
        return n;
    }

    // ---------------------------------------------------------------- 通用小工具

    /** 状态栏里显示站点名：去掉协议与路径，出错就退回「网页」。 */
    public static String siteOf(String url) {
        if (url == null || url.length() == 0) return "网页";
        try {
            String s = url.replaceFirst("^https?://", "");
            int cut = s.indexOf('/');
            if (cut > 0) s = s.substring(0, cut);
            return s;
        } catch (Throwable t) {
            return "网页";
        }
    }

    /** 递归删除：目录与文件都删，删不掉不抛异常（用在清工作区、清会话回收站）。 */
    public static void deleteTree(File f) {
        if (f == null) return;
        File[] fs = f.listFiles();
        if (fs != null) for (File c : fs) deleteTree(c);
        f.delete();
    }

    /** 取文件显示名。拿不到时返回「附件」，不能带任何扩展名，否则会被按格式误判。 */
    public static String fileNameOf(Context c, Uri uri) {
        String name = "附件";
        try {
            android.database.Cursor cu = c.getContentResolver().query(uri, null, null, null, null);
            if (cu != null) {
                int idx = cu.getColumnIndex(android.provider.OpenableColumns.DISPLAY_NAME);
                if (cu.moveToFirst() && idx >= 0) name = cu.getString(idx);
                cu.close();
            }
        } catch (Throwable ignored) {
        }
        return name == null || name.trim().length() == 0 ? "附件" : name;
    }

    /** 图片按长边 1280 压成 JPEG 存到 dest：省内存也省上行，失败返回 false。 */
    public static boolean saveScaled(Context c, Uri uri, File dest) {
        try {
            BitmapFactory.Options b = new BitmapFactory.Options();
            b.inJustDecodeBounds = true;
            InputStream in = c.getContentResolver().openInputStream(uri);
            BitmapFactory.decodeStream(in, null, b);
            in.close();
            if (b.outWidth <= 0 || b.outHeight <= 0) return false;
            int longSide = Math.max(b.outWidth, b.outHeight);
            int sample = 1;
            while (longSide / sample > 2048) sample *= 2;
            BitmapFactory.Options o = new BitmapFactory.Options();
            o.inSampleSize = sample;
            in = c.getContentResolver().openInputStream(uri);
            Bitmap bm = BitmapFactory.decodeStream(in, null, o);
            in.close();
            if (bm == null) return false;
            int w = bm.getWidth(), h = bm.getHeight();
            float k = Math.min(1f, 1280f / Math.max(w, h));
            Bitmap scaled = bm;
            if (k < 1f) {
                scaled = Bitmap.createScaledBitmap(bm, Math.max(1, (int) (w * k)),
                        Math.max(1, (int) (h * k)), true);
                if (scaled != bm) bm.recycle();
            }
            FileOutputStream fo = new FileOutputStream(dest);
            scaled.compress(Bitmap.CompressFormat.JPEG, 90, fo);
            fo.close();
            if (scaled != bm) scaled.recycle();
            return dest.length() > 0;
        } catch (Throwable t) {
            return false;
        }
    }

    /** 汉字个数：用来判断一段话是中文还是英文，翻译方向靠它定。 */
    public static int countCjk(String s) {
        int n = 0;
        if (s == null) return 0;
        for (int i = 0; i < s.length(); i++) {
            char ch = s.charAt(i);
            if (ch >= '\u4e00' && ch <= '\u9fa5') n++;
        }
        return n;
    }

    /** 本机在局域网里的 IPv4 地址：拿不到返回空串，由调用方决定退回回环。 */
    public static String lanIp() {
        try {
            java.util.Enumeration<java.net.NetworkInterface> nis =
                    java.net.NetworkInterface.getNetworkInterfaces();
            while (nis != null && nis.hasMoreElements()) {
                java.net.NetworkInterface ni = nis.nextElement();
                if (!ni.isUp() || ni.isLoopback()) continue;
                java.util.Enumeration<java.net.InetAddress> as = ni.getInetAddresses();
                while (as.hasMoreElements()) {
                    java.net.InetAddress a = as.nextElement();
                    if (a.isLoopbackAddress()) continue;
                    if (a instanceof java.net.Inet4Address) {
                        String h = a.getHostAddress();
                        if (h != null && h.length() > 0) return h;
                    }
                }
            }
        } catch (Throwable ignored) {
        }
        return "";
    }

    /** 进程当前实际占了多少常驻内存（MB）。读 /proc/self/statm 第二列，单位是页。
     *  用途：加载模型前后、卸载前后各读一次，用真实差值来核对内存有没有真的吃掉/还回去。 */
    public static long rssMb() {
        java.io.BufferedReader r = null;
        try {
            r = new java.io.BufferedReader(new java.io.FileReader("/proc/self/statm"));
            String line = r.readLine();
            if (line == null) return -1;
            String[] p = line.trim().split("\\s+");
            if (p.length < 2) return -1;
            long pages = Long.parseLong(p[1]);
            long pageSize = 4096L;
            return pages * pageSize / (1024L * 1024L);
        } catch (Throwable t) {
            return -1;
        } finally {
            try {
                if (r != null) r.close();
            } catch (Throwable ignored) {
            }
        }
    }
}