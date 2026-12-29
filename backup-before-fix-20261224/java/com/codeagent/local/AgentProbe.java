package com.codeagent.local;

import android.content.Context;

import java.io.File;

/**
 * 智能体自检：视觉、视频、音频三条链路各跑一遍真东西，把真实输出交回来。
 *
 * <p>从主循环里拆出来的原因：这三条自检加起来五百来行，和「怎么组织一次对话」没有关系，
 * 混在一起只会让主循环更难读。它们只依赖设置、推理引擎和「确保模型已加载」这一件事，
 * 所以把后者收成一个宿主接口传进来，不反向依赖智能体本身。
 */
final class AgentProbe {

    /** 自检需要的两件外部能力，由智能体提供，避免这里反向抱住整个 Agent。 */
    interface Host {
        boolean ensureModel();

        String mmprojForTurn();
    }

    private final Context ctx;
    private final Prefs prefs;
    private final Tuning tuning;
    private final LlmEngine engine;
    private final Host host;

    AgentProbe(Context ctx, Prefs prefs, Tuning tuning, LlmEngine engine, Host host) {
        this.ctx = ctx;
        this.prefs = prefs;
        this.tuning = tuning;
        this.engine = engine;
        this.host = host;
    }
    /**
     * 视觉链路自检：从「加载主模型 → 挂 mmproj → 拼带 marker 的提示词 → 真推理」整条走一遍。
     * 给用户的可验证证据，而不是「应该能用」。
     */
    String visionSelfTest(String givenPath) {
        StringBuilder log = new StringBuilder();
        if (!host.ensureModel()) {
            return "自检失败：主模型没加载成功（" + engine.getLastError() + "）";
        }
        log.append("主模型：").append(engine.modelInfo()).append("\n");
        String mp = host.mmprojForTurn();
        if (prefs.visionOn() && mp != null && mp.length() > 0 && new File(mp).exists()) {
            if (!engine.hasVision()) {
                boolean ok = engine.loadMmproj(mp, prefs.i(Prefs.K_THREADS, 6));
                log.append("挂 mmproj：").append(ok ? engine.visionInfo() : "失败 " + engine.getLastError()).append("\n");
            } else {
                log.append("挂 mmproj：已在（").append(engine.visionInfo()).append("）\n");
            }
        } else {
            log.append("挂 mmproj：未启用或未选文件（visionOn=").append(prefs.visionOn())
                    .append(" path=").append(mp).append("）\n");
        }
        if (!engine.hasVision()) {
            return log.append("结论：视觉不可用，图片会被忽略。请先在设置页选对 mmproj。").toString();
        }
        // 图片：命令行给了就用它；没给就取缓存里最近一张附件
        String img = givenPath;
        if (img == null || img.length() == 0) {
            File dir = new File(App.ctx().getCacheDir(), "attach");
            File[] fs = dir.listFiles();
            if (fs != null && fs.length > 0) {
                java.util.Arrays.sort(fs, new java.util.Comparator<File>() {
                    public int compare(File a, File b) {
                        return Long.compare(b.lastModified(), a.lastModified());
                    }
                });
                img = fs[0].getAbsolutePath();
            }
        }
        if (img == null || img.length() == 0 || !new File(img).exists()) {
            return log.append("结论：没有可测的图片（命令行给个绝对路径，或先在对话里挂一张图）").toString();
        }
        log.append("测试图片：").append(img).append(" · ").append(Util.humanSize(new File(img).length())).append("\n");
        String marker = engine.visionMarker();
        String[] roles = {"system", "user"};
        String[] contents = {"你是看图助手，只做客观描述，不要编造看不见的内容。",
                marker + "\n用一句话说清楚这张图里有什么（中文，20 字以内）。"};
        String prompt = engine.formatChat(roles, contents, true);
        if (prompt == null || prompt.trim().length() == 0) {
            prompt = "<|im_start|>system\n你是看图助手。<|im_end|>\n<|im_start|>user\n"
                    + marker + "\n这张图里有什么？<|im_end|>\n<|im_start|>assistant\n";
        }
        log.append("提示词长度：").append(prompt.length()).append(" · 含 marker=")
                .append(prompt.contains(marker)).append("\n");
        App.append("debug_pipeline.txt", "[视觉自检] " + log.toString().replace("\n", " | "));
        long t0 = System.currentTimeMillis();
        engine.start(prompt, img, 96, 0.2f, 0.8f, 20, 1.05f,
                prefs.i(Prefs.K_SEED, 42));
        long last = System.currentTimeMillis();
        String shownT = "";
        long idleLimit = 150000L;   // 纯 CPU 上图片编码 + 预填常常 30–90s，30s 就掐会误判成“没输出”
        long totalLimit = 240000L;
        while (engine.isRunning()) {
            long now = System.currentTimeMillis();
            String snap = engine.poll();
            if (!snap.equals(shownT)) {
                shownT = snap;
                last = now;
            }
            if (now - t0 > totalLimit) {
                engine.cancel();
                log.append("结论：240s 还没跑完，已中止（换更小的图或关掉视觉）\n");
                break;
            }
            if (now - last > idleLimit) {
                engine.cancel();
                log.append("结论：150s 内没有任何新 token（图片编码可能卡住或内存不足）\n");
                break;
            }
            try {
                Thread.sleep(100);
            } catch (InterruptedException ignored) {
            }
        }
        String out = engine.poll();
        long ms = System.currentTimeMillis() - t0;
        App.append("debug_pipeline.txt", "[视觉自检输出] " + ms + "ms | " + out);
        log.append("耗时：").append(ms).append("ms\n");
        log.append("模型输出：").append(out == null || out.trim().length() == 0 ? "（空）" : out.trim());
        return log.toString();
    }

    /**
     * 视频链路（本地）：读元信息 → 抽帧 → 视觉模型逐帧描述；音轨 → whisper 转写。
     * 真视频、真解码、真推理，所有耗时与输出都落 debug_video.txt。
     */
    String videoSelfTest(String givenPath) {
        StringBuilder log = new StringBuilder();
        File video = null;
        if (givenPath != null && givenPath.trim().length() > 0) video = new File(givenPath.trim());
        if (video == null || !video.exists()) {
            // 没给路径：翻缓存附件目录找最近一个视频
            File dir = new File(App.ctx().getCacheDir(), "attach");
            File[] fs = dir.listFiles();
            if (fs != null) {
                java.util.Arrays.sort(fs, new java.util.Comparator<File>() {
                    public int compare(File a, File b) {
                        return Long.compare(b.lastModified(), a.lastModified());
                    }
                });
                for (File f : fs) {
                    String n = f.getName().toLowerCase(java.util.Locale.US);
                    if (n.endsWith(".mp4") || n.endsWith(".mkv") || n.endsWith(".mov") || n.endsWith(".3gp") || n.endsWith(".webm")) {
                        video = f;
                        break;
                    }
                }
            }
        }
        if (video == null || !video.exists()) {
            return "视频自检：没有可测的视频。用法「vid /sdcard/xxx.mp4」，或先把视频当附件挂进对话。";
        }
        log.append("=== 视频线（本地，无 ffmpeg）===\n");
        log.append("文件：").append(video.getAbsolutePath()).append(" · ").append(Util.humanSize(video.length())).append("\n");

        MediaVideo.Info info = MediaVideo.probe(App.ctx(), video);
        if (info.err.length() > 0 && info.durationMs <= 0) {
            return log.append("读取视频失败：").append(info.err).append("（可能不是视频文件，或编码不被系统支持）").toString();
        }
        int w = info.rotation == 90 || info.rotation == 270 ? info.height : info.width;
        int h = info.rotation == 90 || info.rotation == 270 ? info.width : info.height;
        log.append("时长 ").append(MediaVideo.hms(info.durationMs)).append("（").append(info.durationMs).append("ms）· ")
                .append(w).append("×").append(h).append(" · 旋转 ").append(info.rotation).append("°\n");

        // ① 抽帧（按时长 + 可用内存自动，或用户设定的上限）
        long t0 = System.currentTimeMillis();
        File vdir = new File(App.ctx().getCacheDir(), "vframes");
        java.util.List<File> frames = MediaVideo.frames(App.ctx(), video, info, prefs.i("vid_frames", 0), vdir);
        log.append("① 抽帧：").append(frames.size()).append(" 张，耗时 ").append(System.currentTimeMillis() - t0).append("ms")
                .append("（每张长边≤768，关键帧）\n");
        if (frames.isEmpty()) log.append("   ⚠ 抽帧为空：这段视频可能只有音频轨，或关键帧解不出来\n");

        // ② 音轨转写：复用 AudioDecode（它只挑 audio/ 轨道，视频里的音轨也能拿到）
        String transcript = "";
        try {
            AudioDecode.Result a = AudioDecode.decodeUri(App.ctx(), android.net.Uri.fromFile(video), 0, 16000);
            log.append("② 音轨：").append(a.durationMs).append("ms → ").append(a.pcm16k.length).append(" 采样（16k 单声道）");
            if (a.note.length() > 0) log.append("（").append(a.note).append("）");
            log.append("\n");
            String wm = prefs.asrModelAuto();
            if (a.pcm16k.length > 0 && wm != null && wm.length() > 0 && prefs.b(Prefs.K_ASR_ON, true)) {
                WhisperEngine we = new WhisperEngine();
                try {
                    boolean ok = we.load(wm, tuning.asrThreads());
                    log.append("   whisper：").append(ok ? we.info() : "加载失败 " + we.info()).append("\n");
                    if (ok) {
                        long t1 = System.currentTimeMillis();
                        transcript = transcribeLong(we, a.pcm16k, prefs.str(Prefs.K_ASR_LANG, "auto"),
                                tuning.asrThreads(), log,
                                new File(new File(App.ctx().getFilesDir(), "workspace"),
                                        "subtitles-" + stripExt(video.getName()) + ".srt"));
                        log.append("   转写总耗时 ").append(System.currentTimeMillis() - t1).append("ms → ")
                                .append(transcript == null || transcript.trim().length() == 0 ? "（空）" : transcript.trim()).append("\n");
                    }
                } finally {
                    we.unload();
                }
            } else if (wm == null || wm.length() == 0) {
                log.append("   whisper：没有可用模型，跳过转写\n");
            } else if (a.pcm16k.length == 0) {
                log.append("   音轨解码为空，跳过转写\n");
            }
        } catch (Throwable t) {
            log.append("② 音轨：无（").append(String.valueOf(t.getMessage())).append("）\n");
        }

        // ③ 逐帧视觉描述：优先主模型（挂了 mmproj 时），否则借子智能体池的 vision 角色
        if (frames.isEmpty()) {
            log.append("③ 视觉：跳过（没有帧）\n");
        } else {
            boolean mainVision = host.ensureModel() && engine.hasVision();
            if (!mainVision) {
                String mp = host.mmprojForTurn();
                if (prefs.visionOn() && mp != null && mp.length() > 0 && new File(mp).exists() && host.ensureModel()) {
                    engine.loadMmproj(mp, prefs.i(Prefs.K_THREADS, 6));
                    mainVision = engine.hasVision();
                }
            }
            LlmEngine ve = engine;
            ModelPool pool = null;
            boolean pooled = false;
            if (!mainVision) {
                pool = new ModelPool(App.ctx());
                ve = pool.acquire("vision", prefs.i("sub_ctx", 4096), prefs.i(Prefs.K_THREADS, 6));
                pooled = ve != null;
                log.append("③ 视觉：主模型没有投影器，改用子智能体 vision 角色 → ")
                        .append(pooled ? "已加载" : "不可用（" + pool.lastReason + "）").append("\n");
            } else {
                log.append("③ 视觉：用主模型 + 已挂投影器（").append(engine.visionInfo()).append("）\n");
            }
            if (ve != null && ve.hasVision()) {
                String sys = "你是视频画面解说。只根据这一帧图像说话，不要编造前后剧情。";
                String marker = ve.visionMarker();
                for (int i = 0; i < frames.size(); i++) {
                    File fr = frames.get(i);
                    long ts = info.durationMs * (i + 1) / (frames.size() + 1);
                    String q = marker + "\n这是视频第 " + (i + 1) + "/" + frames.size() + " 帧（约 " + MediaVideo.hms(ts)
                            + "）。用不超过 40 字说明画面里的人/物/动作/场景。";
                    long t = System.currentTimeMillis();
                    String cap = "";
                    try {
                        ve.start(ve.formatChat(new String[]{"system", "user"}, new String[]{sys, q}, true),
                                fr.getAbsolutePath(), 96, 0.3f, 0.9f, 40, 1.1f, prefs.i(Prefs.K_SEED, 42));
                        long deadline = t + 120000L;
                        while (ve.isRunning() && System.currentTimeMillis() < deadline) {
                            try {
                                Thread.sleep(120);
                            } catch (InterruptedException ignored) {
                            }
                        }
                        cap = ve.poll();
                        if (ve.isRunning()) ve.cancel();
                    } catch (Throwable ex) {
                        cap = "推理异常：" + ex.getMessage();
                    }
                    log.append("   帧").append(i + 1).append("（").append(MediaVideo.hms(ts)).append("，")
                            .append(System.currentTimeMillis() - t).append("ms）：")
                            .append(cap == null || cap.trim().length() == 0 ? "（空）" : cap.trim().replace("\n", " ")).append("\n");
                }
            } else if (ve != null) {
                log.append("   视觉模型加载了但没有投影器，无法看图\n");
            }
            if (pooled && pool != null) pool.release();
        }

        log.append("结论：视频线").append(frames.isEmpty() && transcript.trim().length() == 0 ? "未产出内容 ⚠" : "跑通 ✅")
                .append("（帧描述 + 音轨转写都在上面，原始记录在 files/debug_video.txt）");
        String res = log.toString();
        App.append("debug_video.txt", "[视频自检] " + res);
        return res;
    }


    /**
     * 长音频分段转写：whisper 的上下文本来就只有 30 秒级，整段硬塞会漏，
     * 按 60 秒切（留工整边界），逐段转写再拼接；段数只由音频长度决定。
     */
    private String transcribeLong(WhisperEngine w, float[] pcm, String lang, int threads, StringBuilder log, File srtFile) {
        final int chunk = 16000 * 60;
        int total = pcm.length;
        StringBuilder sb = new StringBuilder();
        StringBuilder srt = new StringBuilder();
        int segs = (total + chunk - 1) / Math.max(1, chunk);
        for (int i = 0; i < segs; i++) {
            int from = i * chunk;
            int to = Math.min(total, from + chunk);
            float[] seg = new float[to - from];
            System.arraycopy(pcm, from, seg, 0, seg.length);
            long t = System.currentTimeMillis();
            String part = w.transcribe(seg, lang == null ? "" : lang, false, threads);
            String clean = part == null ? "" : part.trim();
            if (clean.length() > 0) {
                if (sb.length() > 0) sb.append("，");
                sb.append(clean);
                srt.append(i + 1).append('\n')
                        .append(srtTime(from * 1000L / 16000)).append(" --> ")
                        .append(srtTime(to * 1000L / 16000)).append('\n')
                        .append(clean.replace("\n", " ")).append("\n\n");
            }
            if (log != null) {
                log.append("   段 ").append(i + 1).append("/").append(segs)
                        .append("（").append(MediaVideo.hms((long) to * 1000 / 16000)).append(" 止）")
                        .append(System.currentTimeMillis() - t).append("ms：")
                        .append(clean.length() == 0 ? "（空）" : clean.replace("\n", " "))
                        .append("\n");
            }
        }
        if (srtFile != null && srt.length() > 0) {
            try {
                if (!srtFile.getParentFile().exists()) srtFile.getParentFile().mkdirs();
                Util.writeText(srtFile, srt.toString());
                if (log != null) log.append("   字幕已导出：").append(srtFile.getAbsolutePath()).append("\n");
            } catch (Throwable t) {
                if (log != null) log.append("   字幕导出失败：").append(t).append("\n");
            }
        }
        return sb.toString();
    }

    private static String stripExt(String name) {
        if (name == null) return "video";
        int d = name.lastIndexOf('.');
        return d > 0 ? name.substring(0, d) : name;
    }

    private static String srtTime(long ms) {
        long h = ms / 3600000, m = (ms / 60000) % 60, s = (ms / 1000) % 60, x = ms % 1000;
        return String.format(java.util.Locale.US, "%02d:%02d:%02d,%03d", h, m, s, x);
    }

    /**
     * 音频链路自检：给一段音频（不给就用缓存里最近一段），依次验证
     * ① 解码重采样 ② whisper 本地转写 ③（模型支持时）原生音频推理。
     * 每一步都带耗时和真实输出，用来证明“能用”，而不是“应该能用”。
     */
    String audioSelfTest(String givenPath) {
        StringBuilder log = new StringBuilder();
        String res;
        try {
            res = audioSelfTestRun(givenPath, log);
        } catch (Throwable t) {
            res = log.append("自检异常：").append(t).toString();
        }
        // 不管走到哪一步退出都落盘：真机上能直接 cat 出来看，而不是“没生成文件”
        App.append("debug_audio.txt", "[音频自检] " + res.replace("\n", " | "));
        return res;
    }

    private String audioSelfTestRun(String givenPath, StringBuilder log) {
        String ap = givenPath;
        if (ap == null || ap.length() == 0) {
            File dir = new File(App.ctx().getCacheDir(), "attach");
            File[] fs = dir.listFiles();
            if (fs != null) {
                java.util.Arrays.sort(fs, new java.util.Comparator<File>() {
                    public int compare(File a, File b) {
                        return Long.compare(b.lastModified(), a.lastModified());
                    }
                });
                for (File f : fs) {
                    if (f.getName().startsWith("audio")) {
                        ap = f.getAbsolutePath();
                        break;
                    }
                }
            }
        }
        if (ap == null || ap.length() == 0 || !new File(ap).exists()) {
            return "音频自检：没有可测的音频（在对话里用 🎤 录一段，或 atest 后面给个绝对路径）";
        }
        log.append("音频文件：").append(ap).append(" · ").append(Util.humanSize(new File(ap).length())).append("\n");

        // ① 解码 + 重采样
        float[] pcm16 = null;
        try {
            long t0 = System.currentTimeMillis();
            AudioDecode.Result r = AudioDecode.decodeUri(App.ctx(), android.net.Uri.fromFile(new File(ap)), 0, 16000);
            pcm16 = r.pcm16k;
            long ms = System.currentTimeMillis() - t0;
            log.append("① 解码：").append(r.durationMs).append("ms 音频 → ")
                    .append(pcm16.length).append(" 采样（16k 单声道），耗时 ").append(ms).append("ms");
            if (r.note.length() > 0) log.append("（").append(r.note).append("）");
            log.append("\n");
        } catch (Throwable t) {
            return log.append("① 解码失败：").append(t).toString();
        }
        if (pcm16 == null || pcm16.length == 0) return log.append("① 解码结果为空").toString();

        // ② whisper 本地转写（自检用独立实例，测完立刻卸载，不留常驻内存）
        String model = prefs.asrModelAuto();
        if (model == null || model.length() == 0) return log.append("② 转写：没有可用 whisper 模型（把 ggml-*.bin 放进 models 目录，或 设置 → 音频处理 里选）").toString();
        WhisperEngine w = new WhisperEngine();
        try {
            long t1 = System.currentTimeMillis();
            boolean ok = w.load(model, tuning.asrThreads());
            long loadMs = System.currentTimeMillis() - t1;
            if (!ok) return log.append("② 模型加载失败：").append(w.lastError()).toString();
            log.append("② whisper：").append(w.info()).append("，加载 ").append(loadMs).append("ms\n");
            long t2 = System.currentTimeMillis();
            String tr = transcribeLong(w, pcm16,
                    "auto".equalsIgnoreCase(prefs.asrLang()) ? "" : prefs.asrLang(),
                    tuning.asrThreads(), log, null);
            long trMs = System.currentTimeMillis() - t2;
            log.append("   转写耗时 ").append(trMs).append("ms → ")
                    .append(tr == null || tr.trim().length() == 0 ? "（空）" : tr.trim()).append("\n");
        } catch (Throwable t) {
            log.append("② 转写异常：").append(t).append("\n");
        } finally {
            try { w.unload(); } catch (Throwable ignored) { }
        }

        // ③ 原生音频（只有装了 Omni 类模型 + 音频 mmproj 才走得到）
        if (!host.ensureModel()) return log.toString() + "③ 原生音频：主模型没加载成功（" + engine.getLastError() + "）";
        if (!engine.hasAudio()) {
            log.append("③ 原生音频：不可用（").append(engine.visionInfo())
                    .append("），这一项需要 Qwen2.5-Omni 模型 + 它的 mmproj");
            return log.toString();
        }
        try {
            int rate = engine.audioSampleRate();
            if (rate <= 0) rate = 16000;
            AudioDecode.Result r2 = AudioDecode.decodeUri(App.ctx(),
                    android.net.Uri.fromFile(new File(ap)), 0, rate);
            String marker = engine.visionMarker();
            String[] roles = {"system", "user"};
            String[] contents = {"你是语音助手，只描述音频里真实听得到的内容，不要编造。",
                    marker + "\n这段音频里说了什么？用中文一句话回答。"};
            String prompt = engine.formatChat(roles, contents, true);
            if (prompt == null || prompt.trim().length() == 0) {
                return log.append("③ 提示词拼装失败").toString();
            }
            log.append("③ 原生音频：采样率 ").append(rate).append("Hz，")
                    .append(r2.pcm16k.length).append(" 采样\n");
            long t3 = System.currentTimeMillis();
            engine.startTurn(prompt, null, r2.pcm16k, 96, 0.2f, 0.8f, 20, 1.05f,
                    prefs.i(Prefs.K_SEED, 42));
            String shown = "";
            long last = System.currentTimeMillis();
            while (engine.isRunning()) {
                if (System.currentTimeMillis() - t3 > 240000) {
                    engine.cancel();
                    log.append("   240s 未完成，已中止\n");
                    break;
                }
                String snap = engine.poll();
                if (!snap.equals(shown)) {
                    shown = snap;
                    last = System.currentTimeMillis();
                }
                if (System.currentTimeMillis() - last > 150000) {
                    engine.cancel();
                    log.append("   150s 无新 token（音频编码可能卡住或内存不足）\n");
                    break;
                }
                try { Thread.sleep(100); } catch (InterruptedException ignored) { }
            }
            String out = engine.poll();
            log.append("   耗时 ").append(System.currentTimeMillis() - t3).append("ms → ")
                    .append(out == null || out.trim().length() == 0 ? "（空）" : out.trim()).append("\n");
        } catch (Throwable t) {
            log.append("③ 原生音频异常：").append(t).append("\n");
        }
        return log.toString();
    }
    /**
     * 视觉链路自检：从「加载主模型 → 挂 mmproj → 拼带 marker 的提示词 → 真推理」整条走一遍。
     * 给用户的可验证证据，而不是「应该能用」。
     */
    String vision(String givenPath) {
        return visionSelfTest(givenPath);
    }

    String video(String givenPath) {
        return videoSelfTest(givenPath);
    }

    String audio(String givenPath) {
        return audioSelfTest(givenPath);
    }
}