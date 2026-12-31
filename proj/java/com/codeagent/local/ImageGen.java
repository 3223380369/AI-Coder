package com.codeagent.local;

import java.io.ByteArrayOutputStream;
import java.io.File;
import java.io.InputStream;
import java.io.OutputStream;
import java.net.HttpURLConnection;
import java.net.URL;
import java.net.URLEncoder;
import java.text.SimpleDateFormat;
import java.util.Date;
import java.util.Locale;
import java.util.Random;

/**
 * 手机端出图。电脑版有本地扩散，手机跑不动那套大模型，所以这里对齐的是电脑版也有的「在线通道」：
 * 默认走免密的在线出图服务，也可以在设置里填自己的接口模板（含 {prompt}/{width}/{height}/{seed} 占位符）和令牌。
 * 不做本地降级示意图——画不出来就如实说画不出来，不拿占位图冒充。
 */
public class ImageGen {

    public static final String DEF_BASE = "https://image.pollinations.ai/prompt/{prompt}?width={width}&height={height}&seed={seed}&nologo=true";

    public static class Result {
        public boolean ok;
        public String file = "";
        public long bytes;
        public String error = "";
        public String url = "";
        /** local = 手机本地扩散模型；online = 在线通道。 */
        public String via = "online";
        /** 附加说明：比如指定了自动、本地失败后回落在线，这里写清为什么回落。 */
        public String note = "";
    }

    public static int clampSize(int v) {
        if (v <= 0) return 768;
        if (v < 256) return 256;
        if (v > 2048) return 2048;
        return v;
    }

    /** 设置里填的模板；留空用默认在线服务。 */
    public static String template(Prefs p) {
        String t = p.str(Prefs.K_IMAGE_API_BASE, "").trim();
        return t.length() == 0 ? DEF_BASE : t;
    }

    public static String buildUrl(Prefs p, String prompt, int w, int h, long seed) {
        String t = template(p);
        String enc;
        try {
            enc = URLEncoder.encode(prompt, "UTF-8");
        } catch (Exception e) {
            enc = prompt.replace(" ", "%20");
        }
        return t.replace("{prompt}", enc)
                .replace("{width}", String.valueOf(w))
                .replace("{height}", String.valueOf(h))
                .replace("{seed}", String.valueOf(seed));
    }

    public static Result generate(Workspace ws, Prefs p, String prompt) {
        Result r = new Result();
        if (!p.b(Prefs.K_IMAGE_GEN_ON, true)) {
            r.error = "出图功能已在设置里关掉";
            return r;
        }
        String pt0 = prompt == null ? "" : prompt.trim();
        if (pt0.length() == 0) {
            r.error = "提示词是空的";
            return r;
        }
        // 先看用户选的路子：自动 = 本地能跑就跑本地，跑不了才走在线；本地 = 只跑本地；在线 = 只走在线。
        String eng = p.str(Prefs.K_IMAGE_ENGINE, "auto").trim();
        boolean localReady = ImageLocal.available(p);
        String localWhy = "";
        if ("local".equals(eng)) {
            return ImageLocal.generate(ws, p, pt0);
        }
        if ("auto".equals(eng) && localReady) {
            Result lr = ImageLocal.generate(ws, p, pt0);
            if (lr.ok) return lr;
            localWhy = lr.error;
        } else if ("auto".equals(eng)) {
            localWhy = ImageLocal.ready(p);
        }
        Result online = generateOnline(ws, p, pt0);
        if (online.ok && localWhy != null && localWhy.length() > 0) {
            online.note = "这次走的是在线通道：" + localWhy;
        }
        return online;
    }

    private static Result generateOnline(Workspace ws, Prefs p, String prompt) {
        Result r = new Result();
        String pt = prompt == null ? "" : prompt.trim();
        if (pt.length() == 0) {
            r.error = "提示词是空的";
            return r;
        }
        if (pt.length() > 1800) pt = pt.substring(0, 1800);

        int w = clampSize(p.i(Prefs.K_IMAGE_W, 768));
        int h = clampSize(p.i(Prefs.K_IMAGE_H, 768));
        long seed = new Random().nextInt(2000000000);
        String url = buildUrl(p, pt, w, h, seed);
        r.url = url;

        String stamp = new SimpleDateFormat("yyyyMMdd-HHmmss", Locale.CHINA).format(new Date());
        String name = uniqueName(ws, "image-" + stamp, ".jpg");
        File out = ws.resolve(name);
        if (out == null) {
            r.error = "文件名不合法";
            return r;
        }

        HttpURLConnection c = null;
        try {
            URL u = new URL(url);
            c = (HttpURLConnection) u.openConnection();
            c.setConnectTimeout(20000);
            c.setReadTimeout(120000);
            c.setRequestProperty("User-Agent", Util.UA);
            String key = p.str(Prefs.K_IMAGE_API_KEY, "").trim();
            if (key.length() > 0) c.setRequestProperty("Authorization", "Bearer " + key);
            int code = c.getResponseCode();
            if (code != 200) {
                String body = readText(c.getErrorStream(), 300);
                r.error = "接口返回 " + code + (body.length() > 0 ? "：" + body : "");
                return r;
            }
            String type = String.valueOf(c.getContentType());
            InputStream in = c.getInputStream();
            long n = copy(in, out);
            if (n < 512) {
                out.delete();
                r.error = "返回内容太小（" + n + " 字节），不像一张图";
                return r;
            }
            // 只按字节数验收不够：一段 HTML 错误页、被截断的图都可能超过 512 字节。
            // 这里真解码一次（只读头部，不做整图缩放开销），解不出来就当失败并删掉。
            android.graphics.BitmapFactory.Options o = new android.graphics.BitmapFactory.Options();
            o.inJustDecodeBounds = true;
            try {
                android.graphics.BitmapFactory.decodeFile(out.getAbsolutePath(), o);
            } catch (Throwable ignored) {
            }
            if (o.outWidth <= 0 || o.outHeight <= 0) {
                long bad = out.length();
                out.delete();
                r.error = "接口返回的不是能解码的图片（" + bad + " 字节"
                        + (type.length() > 0 && !"null".equals(type) ? "，类型 " + type : "")
                        + "），已删除，没有当成出图成功";
                return r;
            }
            r.ok = true;
            r.file = name;
            r.bytes = n;
            // 后缀按真实解码出来的类型改，不按服务端自称的类型猜
            String mime = o.outMimeType == null ? "" : o.outMimeType.toLowerCase(Locale.US);
            String want = mime.contains("png") ? ".png" : mime.contains("webp") ? ".webp" : ".jpg";
            if (!name.toLowerCase(Locale.US).endsWith(want)) {
                File fixed = ws.resolve(name.substring(0, name.lastIndexOf('.')) + want);
                if (fixed != null && out.renameTo(fixed)) r.file = fixed.getName();
            }
            return r;
        } catch (Exception e) {
            // 下载中断会留下半截文件，删掉再报错，免得工作区里躺着一张打不开的坏图
            try {
                if (out != null && out.exists() && out.length() < 512) out.delete();
            } catch (Throwable ignored) {
            }
            r.error = "连接失败：" + e.getMessage();
            return r;
        } finally {
            if (c != null) c.disconnect();
        }
    }

    /** 同一秒内第二次出图不能覆盖上一张：同名就加 (2)(3)…。 */
    static String uniqueName(Workspace ws, String base, String ext) {
        String n = base + ext;
        int i = 2;
        while (ws.resolve(n) != null && ws.resolve(n).exists()) {
            n = base + "(" + i + ")" + ext;
            i++;
            if (i > 999) break;
        }
        return n;
    }

    private static long copy(InputStream in, File out) throws Exception {
        OutputStream os = new java.io.FileOutputStream(out);
        long n = 0;
        try {
            byte[] buf = new byte[16384];
            int k;
            while ((k = in.read(buf)) > 0) {
                os.write(buf, 0, k);
                n += k;
            }
        } finally {
            try {
                os.close();
            } catch (Exception ignored) {
            }
            try {
                in.close();
            } catch (Exception ignored) {
            }
        }
        return n;
    }

    private static String readText(InputStream in, int cap) {
        if (in == null) return "";
        try {
            ByteArrayOutputStream bo = new ByteArrayOutputStream();
            byte[] buf = new byte[4096];
            int k;
            while ((k = in.read(buf)) > 0 && bo.size() < cap) bo.write(buf, 0, k);
            return new String(bo.toByteArray(), "UTF-8").replaceAll("\\s+", " ").trim();
        } catch (Exception e) {
            return "";
        } finally {
            try {
                in.close();
            } catch (Exception ignored) {
            }
        }
    }
}
