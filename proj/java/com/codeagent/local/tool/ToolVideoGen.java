package com.codeagent.local.tool;


import com.codeagent.local.Prefs;
import com.codeagent.local.*;

import org.json.JSONObject;

import java.io.ByteArrayOutputStream;
import java.io.File;
import java.io.FileOutputStream;
import java.io.InputStream;
import java.io.OutputStream;
import java.net.HttpURLConnection;
import java.net.URL;
import java.net.URLEncoder;

/**
 * 视频生成：手机只下指令，真正出片在电脑上跑。
 *
 * 为什么不放手机：视频扩散要几个 G 的模型和持续显存/内存带宽，手机跑不动也不该硬撑。
 * 所以这条路是「手机发任务 → 电脑执行 → 手机取回 mp4」：
 *   1. POST {电脑地址}/gen/video      提交任务，立刻拿一个 jobId；
 *   2. GET  {电脑地址}/gen/job?id=…   轮询进度；
 *   3. GET  {电脑地址}/gen/file?id=…  把成片下载进工作区。
 *
 * 电脑地址与令牌在设置页「API 服务 → 电脑端」里填。没填就明确告诉用户去填，
 * 不假装成功、也不偷偷退回在线服务。
 */
public class ToolVideoGen implements Tool {

    private static final int POLL_MS = 3000;
    private static final int HTTP_CONNECT_MS = 10000;
    private static final int HTTP_READ_MS = 120000;

    public String name() {
        return "VIDEO";
    }

    public String help() {
        return "<<VIDEO: 画面描述 | 秒数>> 让电脑端真的生成一段视频，成片自动下载进手机工作区（mp4）；"
                + "手机本地不做视频。秒数省略默认 5 秒。需要先在设置→API 服务→电脑端填好地址与令牌，"
                + "电脑上要开着「启用 API 服务」。电脑没连上就如实说没连上。";
    }

    public int level() {
        return 3;
    }

    public String group() {
        return "媒体";
    }

    public String run(ToolCtx c, String arg, String body) throws Exception {
        if (!c.prefs.toolVideoOn()) {
            return "[工具结果 · VIDEO 已被设置关掉]\n设置页「生成与媒体」里把「允许 AI 让电脑生成视频」关掉了，"
                    + "所以这次没提交任务。";
        }
        String base = c.prefs.pcUrl();
        if (base.length() == 0) {
            return "[工具结果 · VIDEO 没配置电脑]\n手机还不知道电脑在哪："
                    + "去「设置 → API 服务 → 电脑端」填电脑的地址（例如 http://192.168.1.20:11434）和令牌。"
                    + "填好之前不要反复试；可以先给出分镜脚本或文字方案。";
        }
        String prompt = arg == null ? "" : arg.trim();
        int seconds = 5;
        int cut = prompt.lastIndexOf('|');
        if (cut >= 0) {
            String tail = prompt.substring(cut + 1).trim().replace("秒", "").replace("s", "").trim();
            try {
                seconds = Integer.parseInt(tail);
            } catch (Throwable ignored) {
            }
            prompt = prompt.substring(0, cut).trim();
        }
        if (prompt.length() == 0 && body != null) prompt = body.trim();
        if (prompt.length() == 0) {
            return "[工具结果 · VIDEO]\n要给画面描述，例如「雨夜的霓虹街道，镜头缓慢推进 | 5」。";
        }
        if (seconds < 1) seconds = 1;
        if (seconds > 60) seconds = 60;

        String root = trimSlash(base);
        c.note("🎬 正在让电脑生成视频…");
        String jobId;
        try {
            JSONObject req = new JSONObject();
            req.put("prompt", prompt);
            req.put("seconds", seconds);
            req.put("width", c.prefs.i(Prefs.K_VIDEO_W, 1280));
            req.put("height", c.prefs.i(Prefs.K_VIDEO_H, 720));
            String resp = postJson(root + "/gen/video", req.toString(), c.prefs.pcToken());
            JSONObject j = new JSONObject(resp);
            jobId = j.optString("jobId", "");
            if (jobId.length() == 0) {
                return "[工具结果 · VIDEO 失败]\n电脑没有返回任务号，原话：" + brief(resp);
            }
        } catch (Throwable t) {
            return "[工具结果 · VIDEO 失败]\n连不上电脑（" + root + "）：" + msg(t)
                    + "\n检查三件事：电脑上开了「启用 API 服务」、手机和电脑在同一局域网、地址和令牌填对了。";
        }

        // 轮询：视频扩散可能要几分钟，这里一直等到电脑说完成或报错
        int waitMin = c.prefs.i(Prefs.K_VIDEO_WAIT_MIN, 30);
        if (waitMin <= 0) waitMin = 30;
        long deadline = System.currentTimeMillis() + waitMin * 60L * 1000L;
        String state = "running";
        String error = null;
        String fileRel = null;
        String lastNote = "";
        while (System.currentTimeMillis() < deadline) {
            try {
                Thread.sleep(POLL_MS);
            } catch (InterruptedException ie) {
                Thread.currentThread().interrupt();
                return "[工具结果 · VIDEO 中断]\n等待被取消了，电脑那边可能还在跑。";
            }
            String resp;
            try {
                resp = getText(root + "/gen/job?id=" + URLEncoder.encode(jobId, "UTF-8"), c.prefs.pcToken());
            } catch (Throwable t) {
                // 一次轮询失败不算失败，可能只是网络抖；继续等
                continue;
            }
            try {
                JSONObject j = new JSONObject(resp);
                state = j.optString("state", "running");
                error = j.has("error") && !j.isNull("error") ? j.optString("error", "") : null;
                fileRel = j.optString("file", "");
                String note = j.optString("note", "");
                if (note.length() > 0 && !note.equals(lastNote)) {
                    lastNote = note;
                    c.note("🎬 " + note);
                }
            } catch (Throwable ignored) {
            }
            if ("done".equals(state) || "error".equals(state)) break;
        }

        if ("error".equals(state)) {
            return "[工具结果 · VIDEO 失败]\n电脑那边报错：" + (error == null ? "没有给出原因" : error)
                    + "\n可以把这句话原样转告用户，或换个更短的描述再试。";
        }
        if (!"done".equals(state)) {
            return "[工具结果 · VIDEO 还在跑]\n等了 " + waitMin + " 分钟还没出片（任务 " + jobId + "）。"
                    + "电脑上可能还在算，也可能卡住了。先说清楚还在生成，别声称已经出片。";
        }

        // 下载成片
        File out = c.uniqueFile("视频_", ".mp4");
        if (out == null) return "[工具结果 · VIDEO]\n输出路径不合法。";
        long bytes;
        try {
            bytes = download(root + "/gen/file?id=" + URLEncoder.encode(jobId, "UTF-8"),
                    c.prefs.pcToken(), out);
        } catch (Throwable t) {
            return "[工具结果 · VIDEO 失败]\n电脑已经出片了，但下载失败：" + msg(t)
                    + "\n可以在电脑上打开工作区里的 " + fileRel + " 自己拿。";
        }
        if (bytes < 1024) {
            try {
                out.delete();
            } catch (Throwable ignored) {
            }
            return "[工具结果 · VIDEO 失败]\n下载到的文件是空的，已删除，没有生成可用视频。";
        }

        String name = c.rel(out);
        return "[工具结果 · VIDEO " + name + "]\n"
                + "电脑已经出片，手机上存成了：" + name + "（" + Math.max(1, bytes / 1024) + " KB，"
                + seconds + " 秒左右）。\n"
                + "过程：手机提交任务 → 电脑生成 → 回传 mp4，全部走局域网，没上传到第三方。"
                + (fileRel.length() > 0 ? "电脑上的原文件：" + fileRel : "")
                + "\n把文件名告诉用户，工作区里可以播放或分享。";
    }

    // ---------------------------------------------------------------- HTTP

    private static String trimSlash(String s) {
        String t = s == null ? "" : s.trim();
        while (t.endsWith("/")) t = t.substring(0, t.length() - 1);
        if (t.length() > 0 && !t.startsWith("http://") && !t.startsWith("https://")) t = "http://" + t;
        return t;
    }

    private static String postJson(String url, String json, String token) throws Exception {
        HttpURLConnection conn = null;
        try {
            conn = (HttpURLConnection) new URL(url).openConnection();
            conn.setRequestMethod("POST");
            conn.setConnectTimeout(HTTP_CONNECT_MS);
            conn.setReadTimeout(HTTP_READ_MS);
            conn.setDoOutput(true);
            conn.setRequestProperty("Content-Type", "application/json; charset=utf-8");
            if (token != null && token.length() > 0) {
                conn.setRequestProperty("Authorization", "Bearer " + token);
            }
            byte[] body = json.getBytes("UTF-8");
            conn.setFixedLengthStreamingMode(body.length);
            OutputStream os = conn.getOutputStream();
            try {
                os.write(body);
                os.flush();
            } finally {
                os.close();
            }
            int code = conn.getResponseCode();
            String text = readAll(code >= 400 ? conn.getErrorStream() : conn.getInputStream());
            if (code >= 400) throw new Exception("HTTP " + code + "：" + brief(text));
            return text;
        } finally {
            if (conn != null) conn.disconnect();
        }
    }

    private static String getText(String url, String token) throws Exception {
        HttpURLConnection conn = null;
        try {
            conn = (HttpURLConnection) new URL(url).openConnection();
            conn.setConnectTimeout(HTTP_CONNECT_MS);
            conn.setReadTimeout(HTTP_READ_MS);
            if (token != null && token.length() > 0) {
                conn.setRequestProperty("Authorization", "Bearer " + token);
            }
            int code = conn.getResponseCode();
            String text = readAll(code >= 400 ? conn.getErrorStream() : conn.getInputStream());
            if (code >= 400) throw new Exception("HTTP " + code + "：" + brief(text));
            return text;
        } finally {
            if (conn != null) conn.disconnect();
        }
    }

    private static long download(String url, String token, File out) throws Exception {
        HttpURLConnection conn = null;
        File tmp = new File(out.getAbsolutePath() + ".part");
        try {
            conn = (HttpURLConnection) new URL(url).openConnection();
            conn.setConnectTimeout(HTTP_CONNECT_MS);
            conn.setReadTimeout(HTTP_READ_MS);
            if (token != null && token.length() > 0) {
                conn.setRequestProperty("Authorization", "Bearer " + token);
            }
            int code = conn.getResponseCode();
            if (code >= 400) throw new Exception("HTTP " + code);
            InputStream in = conn.getInputStream();
            File p = out.getParentFile();
            if (p != null && !p.exists()) p.mkdirs();
            FileOutputStream os = new FileOutputStream(tmp);
            long total = 0;
            try {
                byte[] buf = new byte[64 * 1024];
                while (true) {
                    int n = in.read(buf);
                    if (n <= 0) break;
                    os.write(buf, 0, n);
                    total += n;
                }
                os.flush();
            } finally {
                try {
                    os.close();
                } catch (Throwable ignored) {
                }
                try {
                    in.close();
                } catch (Throwable ignored) {
                }
            }
            // 先写临时文件再改名：下到一半断网不会在工作区里留下半个坏视频
            if (out.exists()) out.delete();
            if (!tmp.renameTo(out)) throw new Exception("改名失败");
            return total;
        } finally {
            if (conn != null) conn.disconnect();
            if (tmp.exists()) tmp.delete();
        }
    }

    private static String readAll(InputStream in) throws Exception {
        if (in == null) return "";
        ByteArrayOutputStream bos = new ByteArrayOutputStream();
        try {
            byte[] buf = new byte[8192];
            while (true) {
                int n = in.read(buf);
                if (n <= 0) break;
                bos.write(buf, 0, n);
                if (bos.size() > 4 * 1024 * 1024) break;
            }
        } finally {
            try {
                in.close();
            } catch (Throwable ignored) {
            }
        }
        return new String(bos.toByteArray(), "UTF-8");
    }

    private static String brief(String s) {
        if (s == null) return "";
        String t = s.trim().replace('\n', ' ');
        return t.length() > 300 ? t.substring(0, 300) + "…" : t;
    }

    private static String msg(Throwable t) {
        if (t == null) return "未知错误";
        String m = t.getMessage();
        return (m == null || m.length() == 0) ? t.toString() : m;
    }
}
