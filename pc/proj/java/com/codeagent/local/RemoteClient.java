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

    public static String chat(String base, String key, String model, JSONArray messages,
                              float temp, int maxTokens, Sink sink) throws Exception {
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
                conn = (HttpURLConnection) new URL(url).openConnection();
                conn.setConnectTimeout(20000);
                conn.setReadTimeout(180000);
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
                BufferedReader br = new BufferedReader(new InputStreamReader(conn.getInputStream(), "UTF-8"));
                String line;
                long last = 0;
                while ((line = br.readLine()) != null) {
                    line = line.trim();
                    if (line.length() == 0) continue;
                    if (!line.startsWith("data:")) continue;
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