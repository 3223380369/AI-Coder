package com.codeagent.local;

import org.json.JSONArray;
import org.json.JSONObject;

import java.io.BufferedReader;
import java.io.InputStream;
import java.io.InputStreamReader;
import java.io.OutputStream;
import java.net.HttpURLConnection;
import java.net.URL;
import java.nio.charset.Charset;
import java.util.HashMap;
import java.util.Map;

/** OpenAI 兼容接口（可选：DeepSeek / OneAPI / LM Studio / Ollama）。 */
public final class RemoteClient {

    public interface Sink {
        void onDelta(String soFar);
    }

    private RemoteClient() {
    }

    /**
     * 读超时：跟着设置里的「单次生成超时」走（0=按本机档位自动），
     * 以前固定 180 秒，长报告在慢网关上必然被自己掐断，看着像模型没能力。
     */
    private static int readTimeoutMs() {
        try {
            android.content.Context c = App.ctx();
            if (c != null) {
                Prefs p = new Prefs(c);
                int manual = p.genTimeoutMs();
                if (manual > 0) return manual;
                return new Tuning(p, new DeviceProfile(c)).genTimeoutMs();
            }
        } catch (Throwable ignored) {
        }
        return 180000;
    }

    public static String chat(String base, String key, String model, JSONArray messages,
                              float temp, int maxTokens, Sink sink) throws Exception {
        // 复制一份再改：下面体积超限会 remove 最早的消息，以前直接动的是调用方传进来的数组，
        // 调用方后面再用这个数组就会莫名其妙少几条。
        messages = new JSONArray(messages == null ? "[]" : messages.toString());
        String url = base;
        if (!url.endsWith("/chat/completions")) {
            if (url.endsWith("/")) url = url.substring(0, url.length() - 1);
            url = url + "/chat/completions";
        }
        JSONObject body = new JSONObject();
        body.put("model", model);
        body.put("messages", messages);
        body.put("temperature", temp);
        body.put("max_tokens", maxTokens);
        body.put("stream", sink != null);

        Map<String, String> headers = new HashMap<>();
        headers.put("Content-Type", "application/json");
        if (key != null && key.trim().length() > 0) {
            headers.put("Authorization", "Bearer " + key.trim());
        }

        // 字节预算要跟着网关的真实上限走，不能只写一个「大数字」：
        // 中文在 UTF-8 里是 3 字节/字，16000 字就是 48000B（≈42KB），很多网关 32~64KB 就回 400。
        // 因此先按 512KB 预算裁，网关真回 400/413 时再按「当前体积的一半」重试，
        // 每次重试都丢最早的非 system 消息，直到装得下或只剩 1 条。
        int limit = 512 * 1024;
        for (int attempt = 0; attempt <= 3; attempt++) {
            byte[] payload = body.toString().getBytes(Charset.forName("UTF-8"));
            if (payload.length > limit) {
                int before = payload.length;
                while (payload.length > limit && messages.length() > 1) {
                    int idx = messages.optJSONObject(0) != null
                            && "system".equals(messages.optJSONObject(0).optString("role", "")) ? 1 : 0;
                    if (idx >= messages.length()) break;
                    messages.remove(idx);
                    body.put("messages", messages);
                    payload = body.toString().getBytes(Charset.forName("UTF-8"));
                }
                App.append("debug_http.txt", "[远端] 请求体 " + before + "B 超过 " + limit
                        + "B，丢最早消息后 " + payload.length + "B · 剩 " + messages.length() + " 条");
            }
            if (payload.length > limit) {
                throw new Exception("请求体 " + (payload.length / 1024) + "KB 超过网关上限 "
                        + (limit / 1024) + "KB（中文按 3 字节/字算），请缩短材料或换网关");
            }

            HttpURLConnection conn = null;
            try {
                conn = (HttpURLConnection) Util.open(new URL(url));
                conn.setConnectTimeout(20000);
                conn.setReadTimeout(readTimeoutMs());
                conn.setRequestMethod("POST");
                conn.setDoOutput(true);
                for (Map.Entry<String, String> e : headers.entrySet()) {
                    conn.setRequestProperty(e.getKey(), e.getValue());
                }
                conn.setRequestProperty("Content-Length", String.valueOf(payload.length));
                OutputStream os = conn.getOutputStream();
                os.write(payload);
                os.flush();
                os.close();

                int code = conn.getResponseCode();
                if (code >= 400) {
                    InputStream es = conn.getErrorStream();
                    String err = readAll(es);
                    String low = err == null ? "" : err.toLowerCase(java.util.Locale.US);
                    boolean tooLarge = code == 413
                            || (code == 400 && payload.length > 8 * 1024
                            && (low.contains("too large") || low.contains("too_large")
                            || low.contains("too long") || low.contains("too_long")
                            || low.contains("exceed") || low.contains("length")
                            || err.contains("超过") || err.contains("过大")));
                    if (tooLarge && attempt < 3 && messages.length() > 1) {
                        // 网关给的真实上限通常介于「一半」和「当前」之间，取一半能一次跨过去
                        limit = Math.max(8 * 1024, payload.length / 2);
                        App.append("debug_http.txt", "[远端] 网关 HTTP " + code + " · 请求体 "
                                + payload.length + "B 被拒，按 " + limit + "B 重新裁 → 第 "
                                + (attempt + 2) + " 次尝试");
                        continue;
                    }
                    throw new Exception("HTTP " + code + " " + Util.truncate(err, 300));
                }

                if (sink == null) {
                    String all = readAll(conn.getInputStream());
                    JSONObject o = new JSONObject(all);
                    return o.getJSONArray("choices").getJSONObject(0).getJSONObject("message")
                            .optString("content", "");
                }

                StringBuilder sb = new StringBuilder();
                StringBuilder raw = new StringBuilder();
                int dataLines = 0;
                BufferedReader br = new BufferedReader(new InputStreamReader(conn.getInputStream(), "UTF-8"));
                String line;
                long last = 0;
                while ((line = br.readLine()) != null) {
                    line = line.trim();
                    if (line.length() == 0) continue;
                    if (!line.startsWith("data:")) {
                        // 有些网关会忽略 stream 参数，直接回一整段普通 JSON。
                        // 以前这些行全被丢掉，最后返回空字符串，上层当成「模型没说话」，
                        // 用户看到的是空白回答，还查不出原因。
                        if (raw.length() < 200000) raw.append(line).append('\n');
                        continue;
                    }
                    dataLines++;
                    String data = line.substring(5).trim();
                    if (data.equals("[DONE]")) break;
                    try {
                        JSONObject o = new JSONObject(data);
                        JSONArray ch = o.optJSONArray("choices");
                        if (ch == null || ch.length() == 0) continue;
                        JSONObject d = ch.getJSONObject(0).optJSONObject("delta");
                        String piece = d == null ? "" : d.optString("content", "");
                        if (piece.length() > 0) {
                            sb.append(piece);
                            long now = System.currentTimeMillis();
                            if (now - last > 60) {
                                last = now;
                                sink.onDelta(sb.toString());
                            }
                        }
                    } catch (Throwable ignored) {
                    }
                }
                br.close();
                if (sb.length() == 0) {
                    // 没收到任何增量：先试着把原始响应当普通 JSON 解析一次
                    String rawBody = raw.length() > 0 ? raw.toString() : "{}";
                    try {
                        JSONObject o = new JSONObject(rawBody);
                        JSONArray ch = o.optJSONArray("choices");
                        if (ch != null && ch.length() > 0) {
                            JSONObject c0 = ch.getJSONObject(0);
                            JSONObject msg = c0.optJSONObject("message");
                            String content = msg != null ? msg.optString("content", "")
                                    : c0.optString("text", "");
                            if (content.length() > 0) sb.append(content);
                        }
                    } catch (Throwable ignored) {
                    }
                    if (sb.length() == 0 && dataLines == 0) {
                        throw new Exception("网关既没按流式返回，也没给出可用的答案正文："
                                + Util.truncate(rawBody, 200));
                    }
                }
                sink.onDelta(sb.toString());
                return sb.toString();
            } finally {
                if (conn != null) {
                    try {
                        conn.disconnect();
                    } catch (Throwable ignored) {
                    }
                }
            }
        }
        throw new Exception("请求体连续 4 次被网关按体积拒绝，请缩短材料或换网关");
    }

    /**
     * 把「文字 + 图片 + 音频」拼成 OpenAI 兼容的 content 数组。
     * 以前云端模式只发纯文本：用户在云端模式下发图，图片被直接丢掉，
     * 模型只能靠文字瞎猜，看着像「它不肯看图」。这里按官方格式真发过去。
     * 单个文件超过 8MB 就不塞（多数网关 base64 上限在 10MB 级），并在 text 里标明。
     */
    public static JSONArray parts(String text, String imagePath, String audioPath) throws Exception {
        JSONArray arr = new JSONArray();
        String note = text == null ? "" : text;
        if (imagePath != null && imagePath.length() > 0) {
            java.io.File f = new java.io.File(imagePath);
            if (f.isFile() && f.length() <= 8L * 1024 * 1024) {
                JSONObject p = new JSONObject();
                p.put("type", "image_url");
                JSONObject u = new JSONObject();
                u.put("url", dataUrl(f, "image/jpeg"));
                p.put("image_url", u);
                JSONObject t0 = new JSONObject();
                t0.put("type", "text");
                t0.put("text", note);
                arr.put(t0);
                arr.put(p);
                note = null;
            } else if (f.isFile()) {
                note = note + "\n（附带的图片 " + f.getName() + " 有 "
                        + (f.length() / 1024 / 1024) + "MB，超过网关 8MB 限制，这次没有上传）";
            }
        }
        if (audioPath != null && audioPath.length() > 0) {
            java.io.File f = new java.io.File(audioPath);
            if (f.isFile() && f.length() <= 8L * 1024 * 1024) {
                if (note != null) {
                    JSONObject t0 = new JSONObject();
                    t0.put("type", "text");
                    t0.put("text", note);
                    arr.put(t0);
                    note = null;
                }
                JSONObject p = new JSONObject();
                p.put("type", "input_audio");
                JSONObject a = new JSONObject();
                a.put("data", base64(f));
                a.put("format", "wav");
                p.put("input_audio", a);
                arr.put(p);
            } else if (f.isFile()) {
                note = (note == null ? "" : note + "\n")
                        + "（附带的音频 " + f.getName() + " 超过 8MB，这次没有上传）";
            }
        }
        if (note != null) {
            JSONObject t0 = new JSONObject();
            t0.put("type", "text");
            t0.put("text", note);
            arr.put(t0);
        }
        return arr;
    }

    private static String dataUrl(java.io.File f, String mime) throws Exception {
        String low = f.getName().toLowerCase(java.util.Locale.US);
        String m = mime;
        if (low.endsWith(".png")) m = "image/png";
        else if (low.endsWith(".webp")) m = "image/webp";
        else if (low.endsWith(".gif")) m = "image/gif";
        return "data:" + m + ";base64," + base64(f);
    }

    private static String base64(java.io.File f) throws Exception {
        java.io.FileInputStream in = new java.io.FileInputStream(f);
        try {
            java.io.ByteArrayOutputStream bos = new java.io.ByteArrayOutputStream((int) Math.min(f.length(), 16L * 1024 * 1024));
            byte[] buf = new byte[65536];
            int n;
            while ((n = in.read(buf)) > 0) bos.write(buf, 0, n);
            return android.util.Base64.encodeToString(bos.toByteArray(), android.util.Base64.NO_WRAP);
        } finally {
            try {
                in.close();
            } catch (Throwable ignored) {
            }
        }
    }

    private static String readAll(InputStream is) {
        if (is == null) return "";
        try {
            java.io.ByteArrayOutputStream bos = new java.io.ByteArrayOutputStream();
            byte[] buf = new byte[8192];
            int n;
            while ((n = is.read(buf)) > 0) bos.write(buf, 0, n);
            return new String(bos.toByteArray(), Charset.forName("UTF-8"));
        } catch (Throwable t) {
            return "";
        } finally {
            try {
                is.close();
            } catch (Throwable ignored) {
            }
        }
    }
}