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
 * 音乐生成，三条路，按「离本机越近越优先」排：
 *
 *   1. 手机本地真模型（MusicGen Small 0.4B，audio.cpp 引擎 + gguf）：
 *      不联网、不要电脑，模型在手机里就能出曲子；比规则合成慢，但这是真的神经网络作曲。
 *   2. 有电脑就用电脑的大模型：POST {电脑}/gen/music，电脑跑 ACE Music / ACE-Step，
 *      48kHz 立体声、能带歌词唱，质量最高，代价是要电脑在线。
 *   3. 都没有才用手机本地的 {@link MusicSynth} 规则合成：几秒出结果，但只是乐理+合成器。
 *
 * 结果里会写清这次走的是哪条路，不许把规则合成说成模型生成，也不许反过来。
 *
 * 用法：<<MUSIC: 描述 | 秒数>>，描述里可写情绪、曲风、快慢、要唱什么词；
 * 秒数不写默认 12 秒（走模型时默认 30 秒）。也可以给一个 json 正文
 * {"prompt":"…","seconds":30,"lyrics":"…"}。
 */
public class ToolMusicGen implements Tool {

    private static final int POLL_MS = 4000;
    private static final int HTTP_CONNECT_MS = 10000;
    private static final int HTTP_READ_MS = 120000;

    public String name() {
        return "MUSIC";
    }

    public String help() {
        // 这句会被拼进模型看到的工具清单，必须说这台手机实际装的那个模型是什么，
        // 写死「MusicGen」会让模型在装了 stable-audio 的机器上自称跑的是 MusicGen。
        String what = "手机里没有音乐模型时退回内置规则合成（几秒出结果，但只是乐理+合成器，不是神经网络作曲）";
        try {
            android.content.Context ac = App.ctx();
            File mm = ac == null ? null : MusicLocal.model(new Prefs(ac));
            if (mm != null) {
                boolean sa = "stable_audio".equals(MusicLocal.familyOf(mm));
                what = "这台手机已装本地模型 " + mm.getName() + "（"
                        + (sa ? "stable-audio 扩散，44.1kHz 立体声，最长 120 秒"
                              : "musicgen，32kHz 单声道，最长 30 秒")
                        + "），发这条就会用它真跑，不联网、不要电脑";
            }
        } catch (Throwable ignored) {
        }
        return "<<MUSIC: 描述 | 秒数>> 生成一段音乐存进工作区（wav）。" + what + "。"
                + "描述里写情绪、曲风、乐器、要不要人声，例如 <<MUSIC: 温柔的钢琴流行，女声轻唱 | 20>>；"
                + "秒数省略时走模型默认 30 秒。生成完只照回执说文件名、时长、体积，不要另编文件名。";
    }

    public int level() {
        return 2;
    }

    public String group() {
        return "媒体";
    }

    public String run(ToolCtx c, String arg, String body) throws Exception {
        if (!c.prefs.toolMusicOn()) {
            return "[工具结果 · MUSIC 已被设置关掉]\n设置页「生成与媒体」里把「允许 AI 生成音乐文件」关掉了，"
                    + "所以这次不生成。要文字方案可以直接讲。";
        }

        String prompt = arg == null ? "" : arg.trim();
        String lyrics = "";
        int seconds = 0;

        // 正文给 json 时优先按 json 解析（模型有时更愿意写结构化参数）
        if (body != null && body.trim().startsWith("{")) {
            try {
                JSONObject j = Tools.json(body);
                if (j.has("prompt")) prompt = j.optString("prompt", prompt).trim();
                if (j.has("seconds")) seconds = j.optInt("seconds", 0);
                if (j.has("lyrics")) lyrics = j.optString("lyrics", "").trim();
            } catch (Throwable ignored) {
            }
        }
        if (prompt.length() == 0 && body != null && !body.trim().startsWith("{")) {
            prompt = body.trim();
        }

        // 支持「描述 | 20」和「描述 20秒」两种写法
        int bar = prompt.lastIndexOf('|');
        if (bar >= 0) {
            String tail = prompt.substring(bar + 1).trim().replace("秒", "").replace("s", "").trim();
            try {
                seconds = Integer.parseInt(tail);
            } catch (Throwable ignored) {
            }
            prompt = prompt.substring(0, bar).trim();
        }
        // 自然语言里的「3 秒 / 20秒 / 30s」也要认：只认「描述 | 20」的话，
        // 用户说「来一段 3 秒的」，模型照样按默认时长出，用户会觉得没听话。
        if (seconds <= 0) {
            java.util.regex.Matcher sm = java.util.regex.Pattern
                    .compile("(\\d{1,3})\\s*(?:秒|s(?!\\w))").matcher(prompt);
            if (sm.find()) {
                try {
                    seconds = Integer.parseInt(sm.group(1));
                } catch (Throwable ignored) {
                }
            }
        }
        boolean explicitSeconds = seconds > 0;
        if (!explicitSeconds) seconds = pickSeconds(prompt, 0);
        if (seconds < 3) seconds = 3;
        if (seconds > 300) seconds = 300;

        if (prompt.length() == 0) {
            return "[工具结果 · MUSIC]\n要给一段描述，例如「轻快的电子舞曲，鼓点强 | 20」。";
        }

        // 1) 手机本地真模型优先：模型在手机里就不用等电脑、不用联局域网
        String localFail = null;
        if (MusicLocal.available(c.prefs)) {
            // 先认模型家族再掐时长：stable-audio 能跑 120 秒，以前一律按 musicgen 的 30 秒上限截，
            // 用户说「创作一段 50 秒的」实际只得到 30 秒，等于没听话。
            File mm = MusicLocal.model(c.prefs, Math.max(10, seconds));
            String fam = mm == null ? "" : MusicLocal.familyOf(mm);
            int cap = MusicLocal.maxSeconds(fam.length() == 0 ? "musicgen" : fam);
            int sec = explicitSeconds ? Math.min(cap, seconds)
                    : Math.min(cap, Math.max(10, seconds));
            // 文案必须跟着这台手机真正装的那个模型走：以前写死「MusicGen 0.4B / 32kHz 单声道」，
            // 装了 stable-audio（44.1kHz 立体声）的机器上 note 和回执都在说假话。
            boolean sa = "stable_audio".equals(fam);
            String label = mm == null ? "本地音乐模型" : mm.getName();
            String fmt = sa ? "44.1kHz 立体声" : "32kHz 单声道";
            c.note("🎵 手机本地用 " + label + " 生成中（" + (sa ? "stable-audio 扩散" : "musicgen")
                    + "，比规则合成慢，别急）…");
            MusicLocal.Result lr = MusicLocal.generate(c.ws, c.prefs, prompt, sec);
            if (lr.ok) {
                return "[工具结果 · MUSIC " + c.rel(c.ws.resolve(lr.file)) + "]\n"
                        + "已在手机本地用模型生成音乐：" + lr.file + "\n"
                        + "模型：" + label + "（" + (sa ? "stable-audio 扩散" : "musicgen") + "）· 引擎 audio.cpp\n"
                        + "时长 " + lr.seconds + " 秒，" + fmt + " wav，"
                        + "文件 " + Math.max(1, lr.bytes / 1024) + " KB，耗时 "
                        + Math.round(lr.elapsedMs / 100.0) / 10.0 + " 秒。\n"
                        + (lr.publicPath != null && lr.publicPath.length() > 0
                            ? "另存到手机文件管理器/音乐播放器可见的位置：" + lr.publicPath + "\n"
                            : "注意：这次没能另存到公共音乐目录，文件只在 App 工作区里。\n")
                        + "描述：" + prompt + "\n"
                        + "说明：这是手机里的真模型推理（不联网、不走电脑），每次结果不会完全一样；"
                        + "要带歌词唱、要别的曲风，可以连电脑走 ACE Music。";
            }
            // 本地模型失败不闷着：先说原因，再往下试电脑/规则合成
            localFail = lr.error == null ? "本地模型没有返回音频" : lr.error;
        }

        String pc = c.prefs.pcUrl();
        if (pc != null && pc.trim().length() > 0) {
            int modelSeconds = explicitSeconds ? seconds : Math.max(seconds, 30);
            String err = null;
            try {
                File out = runOnPc(c, pc.trim(), prompt, lyrics, modelSeconds);
                if (out != null) {
                    return "[工具结果 · MUSIC " + c.rel(out) + "]\n"
                            + "已用电脑端的音乐大模型（ACE Music / ACE-Step）生成：" + c.rel(out) + "\n"
                            + "时长 " + modelSeconds + " 秒，48kHz 立体声 wav，文件 " + Math.max(1, out.length() / 1024) + " KB。"
                            + "描述：" + prompt + "\n"
                            + "说明：这是神经网络作曲（电脑端本地推理，不走在线服务），不会和上次一模一样；"
                            + "想换一版改描述或秒数即可。";
                }
            } catch (Throwable t) {
                err = msg(t);
            }
            // 电脑那条路失败不该让用户拿不到东西：明说原因，再退回本机规则合成
            String head = "[工具结果 · MUSIC · 电脑端模型没成功，本次退回手机本地规则合成]\n"
                    + (localFail == null ? "" : "手机本地模型也没跑成：" + localFail + "\n")
                    + "电脑端原因：" + (err == null ? "电脑没有返回成片" : err) + "\n"
                    + "电脑那边要满足：开着「启用 API 服务」、音乐模型已就位、手机与电脑同一局域网。\n\n";
            return head + localSynth(c, prompt, Math.min(seconds, 120));
        }

        if (localFail != null) {
            return "[工具结果 · MUSIC · 手机本地模型没跑成，本次用规则合成]\n原因：" + localFail
                    + "\n把 musicgen 的 gguf 放进手机 models/music 目录（或在设置里填绝对路径）就能用真模型。\n\n"
                    + localSynth(c, prompt, seconds);
        }
        return localSynth(c, prompt, seconds);
    }

    // ---------------------------------------------------------------- 电脑端模型

    /** 提交 /gen/music，轮询到完成，把 wav 拉回工作区。失败抛异常或返回 null。 */
    private File runOnPc(ToolCtx c, String base, String prompt, String lyrics, int seconds) throws Exception {
        String root = trimSlash(base);
        c.note("🎵 正在让电脑用音乐模型生成（模型推理比规则合成慢，请等几分钟）…");
        JSONObject req = new JSONObject();
        req.put("prompt", prompt);
        req.put("seconds", seconds);
        if (lyrics != null && lyrics.length() > 0) req.put("lyrics", lyrics);
        String resp = postJson(root + "/gen/music", req.toString(), c.prefs.pcToken());
        JSONObject j = new JSONObject(resp);
        String jobId = j.optString("jobId", "");
        if (jobId.length() == 0) throw new IllegalStateException("电脑没有返回任务号：" + brief(resp));

        int waitMin = c.prefs.i(Prefs.K_MUSIC_WAIT_MIN, 45);
        if (waitMin <= 0) waitMin = 45;
        long deadline = System.currentTimeMillis() + waitMin * 60L * 1000L;
        String state = "running";
        String error = null;
        while (System.currentTimeMillis() < deadline) {
            Thread.sleep(POLL_MS);
            String r;
            try {
                r = getText(root + "/gen/job?id=" + URLEncoder.encode(jobId, "UTF-8"), c.prefs.pcToken());
            } catch (Throwable t) {
                continue; // 单次轮询失败不算失败
            }
            JSONObject st;
            try {
                st = new JSONObject(r);
            } catch (Throwable t) {
                continue;
            }
            state = st.optString("state", "running");
            String note = st.optString("note", "");
            if (note.length() > 0) c.note("🎵 " + note + "（已等 " + st.optInt("seconds", 0) + " 秒）");
            if ("done".equals(state)) {
                return download(root, jobId, c);
            }
            if ("error".equals(state)) {
                error = st.optString("error", "电脑报告生成失败");
                break;
            }
        }
        throw new IllegalStateException(error != null ? error
                : ("等了 " + waitMin + " 分钟还没完成（state=" + state + "），可以把 music_wait_min 调大或换更短的秒数"));
    }

    private File download(String root, String jobId, ToolCtx c) throws Exception {
        HttpURLConnection conn = open(root + "/gen/file?id=" + URLEncoder.encode(jobId, "UTF-8"), c.prefs.pcToken());
        try {
            int code = conn.getResponseCode();
            if (code != 200) throw new IllegalStateException("下载成片失败 HTTP " + code);
            File out = c.uniqueFile("音乐_", ".wav");
            if (out == null) throw new IllegalStateException("工作区路径不可用");
            File p = out.getParentFile();
            if (p != null && !p.exists()) p.mkdirs();
            InputStream in = conn.getInputStream();
            OutputStream os = new FileOutputStream(out);
            try {
                byte[] buf = new byte[64 * 1024];
                int n;
                long total = 0;
                while ((n = in.read(buf)) > 0) {
                    os.write(buf, 0, n);
                    total += n;
                }
                os.flush();
                if (total < 1024) throw new IllegalStateException("成片是空的");
            } finally {
                try { os.close(); } catch (Throwable ignored) {}
                try { in.close(); } catch (Throwable ignored) {}
            }
            return out;
        } finally {
            conn.disconnect();
        }
    }

    // ---------------------------------------------------------------- 本机规则合成

    private String localSynth(ToolCtx c, String prompt, int seconds) {
        long seed = c.prefs.i(Prefs.K_MUSIC_SEED, -1);
        if (seed < 0) seed = (prompt + "|" + seconds).hashCode();

        c.note("🎵 正在手机本地规则合成音乐…");
        MusicSynth.Spec sp = MusicSynth.fromPrompt(prompt, seconds, seed);
        byte[] wav;
        MusicSynth.Render r;
        try {
            r = MusicSynth.render(sp);
            wav = MusicSynth.wavOf(r, sp.sampleRate);
        } catch (Throwable t) {
            return "[工具结果 · MUSIC 失败]\n合成过程出错：" + t
                    + "\n可以换成更短的秒数再试，或直接给文字方案。";
        }
        if (wav == null || wav.length < 1000) {
            return "[工具结果 · MUSIC 失败]\n合成结果是空的，这次没有生成文件。";
        }

        File out = c.uniqueFile("音乐_", ".wav");
        if (out == null) return "[工具结果 · MUSIC]\n输出路径不合法。";
        FileOutputStream os = null;
        try {
            File p = out.getParentFile();
            if (p != null && !p.exists()) p.mkdirs();
            os = new FileOutputStream(out);
            os.write(wav);
            os.flush();
        } catch (Throwable t) {
            return "[工具结果 · MUSIC 失败]\n写文件出错：" + t;
        } finally {
            try {
                if (os != null) os.close();
            } catch (Throwable ignored) {
            }
        }

        String name = c.rel(out);
        String styleName = styleName(sp.style);
        String kb = String.valueOf(Math.max(1, out.length() / 1024));
        return "[工具结果 · MUSIC " + name + "]\n"
                + "已在手机本地规则合成音乐：" + name + "\n"
                + "时长 " + seconds + " 秒，曲风「" + styleName + "」，速度 " + sp.bpm + " BPM，"
                + (sp.minor ? "小调" : "大调") + "，情绪「" + sp.mood + "」，"
                + (sp.drums ? "带鼓组" : "无鼓") + "，" + r.bars + " 小节，"
                + "立体声 44.1kHz，文件 " + kb + " KB（工作区里可试听或分享）。\n"
                + "说明：这是手机本地规则合成（乐理 + 合成器），不是模型作曲；"
                + "要模型作曲就在设置→API 服务→电脑端填好电脑地址，让电脑来跑音乐大模型。";
    }

    // ---------------------------------------------------------------- 小工具

    /** 描述里写了时长就按时长走（最多认出 10 分钟），否则按曲风给一个合适的默认长度。 */
    private static int pickSeconds(String prompt, int fallback) {
        String p = prompt == null ? "" : prompt;
        java.util.regex.Matcher m = java.util.regex.Pattern
                .compile("(\\d{1,3})\\s*(秒|s|second)").matcher(p);
        if (m.find()) {
            try {
                int v = Integer.parseInt(m.group(1));
                if (v >= 3) return Math.min(v, 300);
            } catch (Throwable ignored) {
            }
        }
        if (fallback > 0) return fallback;
        if (p.contains("氛围") || p.contains("冥想") || p.contains("环境")) return 30;
        if (p.contains("片头") || p.contains("铃声") || p.contains("提示音")) return 6;
        return 12;
    }

    private static String styleName(int style) {
        switch (style) {
            case MusicSynth.STYLE_AMBIENT:
                return "氛围";
            case MusicSynth.STYLE_ELECTRONIC:
                return "电子";
            case MusicSynth.STYLE_PIANO:
                return "钢琴抒情";
            case MusicSynth.STYLE_ROCK:
                return "摇滚";
            case MusicSynth.STYLE_8BIT:
                return "8-bit";
            default:
                return "流行";
        }
    }

    private static String trimSlash(String s) {
        String v = s == null ? "" : s.trim();
        while (v.endsWith("/")) v = v.substring(0, v.length() - 1);
        return v;
    }

    private static HttpURLConnection open(String url, String token) throws Exception {
        HttpURLConnection conn = (HttpURLConnection) new URL(url).openConnection();
        conn.setConnectTimeout(HTTP_CONNECT_MS);
        conn.setReadTimeout(HTTP_READ_MS);
        if (token != null && token.length() > 0) {
            conn.setRequestProperty("Authorization", "Bearer " + token);
        }
        return conn;
    }

    private static String postJson(String url, String bodyJson, String token) throws Exception {
        HttpURLConnection conn = open(url, token);
        try {
            conn.setRequestMethod("POST");
            conn.setDoOutput(true);
            conn.setRequestProperty("Content-Type", "application/json; charset=utf-8");
            byte[] data = bodyJson.getBytes("UTF-8");
            conn.setFixedLengthStreamingMode(data.length);
            OutputStream os = conn.getOutputStream();
            try {
                os.write(data);
                os.flush();
            } finally {
                os.close();
            }
            int code = conn.getResponseCode();
            InputStream in = code >= 400 ? conn.getErrorStream() : conn.getInputStream();
            String text = readAll(in);
            if (code >= 400) throw new IllegalStateException("HTTP " + code + "：" + brief(text));
            return text;
        } finally {
            conn.disconnect();
        }
    }

    private static String getText(String url, String token) throws Exception {
        HttpURLConnection conn = open(url, token);
        try {
            int code = conn.getResponseCode();
            InputStream in = code >= 400 ? conn.getErrorStream() : conn.getInputStream();
            String text = readAll(in);
            if (code >= 400) throw new IllegalStateException("HTTP " + code + "：" + brief(text));
            return text;
        } finally {
            conn.disconnect();
        }
    }

    private static String readAll(InputStream in) throws Exception {
        if (in == null) return "";
        ByteArrayOutputStream bos = new ByteArrayOutputStream();
        try {
            byte[] buf = new byte[8192];
            int n;
            while ((n = in.read(buf)) > 0) bos.write(buf, 0, n);
        } finally {
            try { in.close(); } catch (Throwable ignored) {}
        }
        return new String(bos.toByteArray(), "UTF-8");
    }

    private static String brief(String s) {
        if (s == null) return "";
        String v = s.trim();
        return v.length() > 240 ? v.substring(0, 240) + "…" : v;
    }

    private static String msg(Throwable t) {
        if (t == null) return "未知错误";
        String m = t.getMessage();
        return m == null || m.length() == 0 ? t.getClass().getSimpleName() : m;
    }
}
