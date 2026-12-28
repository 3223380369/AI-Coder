package com.codeagent.local;

import android.content.Context;

import java.io.File;
import java.util.ArrayList;
import java.util.List;
import java.util.Locale;

/**
 * 共存压测（MobiInfer 研究报告第 4 批，简化版）。
 *
 * <p>要回答的是真问题：语音识别、语音合成、图片生成、聊天这四路同时要跑的时候，
 * 谁先撑不住、撑不住之后能不能恢复。做法分两半，界线划得很清楚：
 *
 * <ul>
 *   <li><b>能真跑的两路真跑</b>：系统语音合成（走系统 TTS 服务）和纯 Java 的音乐合成，
 *       这两条不依赖 arm64 原生库，任何机器上都能当场跑，跑的时候一路采样可用内存，
 *       给出「两条同时跑，峰值吃掉多少」。</li>
 *   <li><b>要吃原生库的三路只做准入账</b>：聊天（llama.cpp）、语音识别（whisper.cpp）、
 *       本地图片生成（stable-diffusion.cpp）都要 arm64 原生库，在 x86 模拟器上加载即崩。
 *       所以这三路只按真实文件与现有公式算「起它要多少 MB」，再和当前可用内存对账，
 *       说清「还能不能再起一路」「先退谁」。这三路的真实共存结果必须在 arm64 真机上跑。</li>
 * </ul>
 *
 * <p>所有数字都注明来源：要么是真实文件大小，要么是现有公式算出来的，要么是当场实测。
 * 缺模型就写「没装，估不了」，不拿假设值凑一张好看的表。
 */
public class MemStress {

    public static final String LOG = "debug_stress.txt";

    /** 一路的开销与准入结论。needMb 为 -1 表示这条不算本进程内存或算不出来。 */
    public static final class Lane {
        public String name = "";
        public long needMb = -1;
        public String basis = "";
        /** 现在能不能起：能 / 不能（原因）/ 不适用。 */
        public String state = "";
    }

    public static String mb(long b) {
        return (b / (1024 * 1024)) + " MB";
    }

    /** 五路各自要吃多少：数全部来自真实文件与现有公式。 */
    public static List<Lane> lanes(Context ctx, Prefs p) {
        List<Lane> out = new ArrayList<Lane>();
        int ctxSize = Math.max(512, p.i(Prefs.K_CTX, Prefs.DEF_CTX));
        int th = Math.max(1, p.i(Prefs.K_THREADS, Math.max(2, new DeviceProfile(ctx).cores / 2)));
        DeviceProfile dp = new DeviceProfile(ctx);

        // ① 聊天：权重 + KV + 循环状态 + 计算缓冲 + 词表，含 5% 余量（MemLedger 同一套算法）
        Lane chat = new Lane();
        chat.name = "聊天（本地模型）";
        String mp = p.modelPath();
        if (mp == null || mp.length() == 0) {
            chat.basis = "还没选主模型";
        } else {
            GgufMeta gm = GgufMeta.read(mp);
            if (!gm.ok) {
                chat.basis = "读不懂这份模型的结构（" + new File(mp).getName() + "）";
            } else {
                chat.needMb = MemLedger.needMb(gm, ctxSize, th);
                chat.basis = new File(mp).getName() + " · 上下文 " + ctxSize + " · 线程 " + th
                        + "（权重 + KV + 缓冲 + 词表，含 5% 余量）";
            }
        }
        out.add(chat);

        // ② 语音识别：whisper 权重就是模型文件本身，运行时还有少量解码缓冲，这里只算权重
        Lane asr = new Lane();
        asr.name = "语音识别（whisper）";
        File w = findWhisper(ctx, p);
        if (w == null) {
            asr.basis = "没装 whisper 模型";
        } else {
            asr.needMb = w.length() / (1024 * 1024);
            asr.basis = w.getName() + " 的文件体积（只算权重，解码缓冲另算，量不大）";
        }
        out.add(asr);

        // ③ 图片生成：本地扩散模型文件体积；没装就是估不了
        Lane img = new Lane();
        img.name = "图片生成（本地扩散）";
        File sd = null;
        try {
            sd = ImageLocal.model(p);
        } catch (Throwable ignored) {
        }
        if (sd == null) {
            img.basis = "没装扩散模型（在线通道另算，不占本进程内存）";
        } else {
            img.needMb = sd.length() / (1024 * 1024);
            img.basis = sd.getName() + " 的文件体积（扩散运行时还有激活缓冲，会更大，这里只算权重）";
        }
        out.add(img);

        // ④ 语音合成：系统 TTS，内存算在系统服务里，不占我们进程
        Lane tts = new Lane();
        tts.name = "语音合成（系统 TTS）";
        tts.needMb = 0;
        tts.basis = "文字发给系统语音服务去念，本进程只留文本";
        out.add(tts);

        // ⑤ 音乐合成：纯 Java 当场合成，不加载模型；峰值随时长涨，下面会实测一次
        Lane mus = new Lane();
        mus.name = "音乐合成（纯 Java）";
        mus.needMb = 0;
        mus.basis = "纯 Java 现场合成，不加载模型（峰值随时长涨，实测值见第三节）";
        out.add(mus);

        // 顺带把「现在能不能起」填上：只对算得出来的几路，按同一份额度判断
        long quota = dp.availMb - MemPlan.RESERVE_MB;
        long used = 0;
        for (Lane l : out) {
            if (l.needMb <= 0) {
                l.state = "";
                continue;
            }
            if (used + l.needMb <= quota) {
                l.state = "现在能起（起完还剩 " + (quota - used - l.needMb) + " MB 额度）";
                used += l.needMb;
            } else {
                l.state = "现在起不了：要 " + l.needMb + " MB，额度只剩 " + (quota - used) + " MB";
            }
        }
        return out;
    }

    /** 在主模型目录与私有 models 目录里找 whisper（和 MainActivity 用的是同一套扫描）。 */
    static File findWhisper(Context ctx, Prefs p) {
        for (File d : ModelDir.all(ctx)) {
            String s = Prefs.scanWhisper(d);
            if (s != null && s.length() > 0) {
                File f = new File(s);
                if (f.isFile()) return f;
            }
        }
        return null;
    }

    /**
     * 真跑那两路：系统朗读 + 音乐合成同时进行，一路采样可用内存。
     * 返回这段的说明文字（也把实测数字带出来）。
     */
    static String live(Context ctx, Prefs p, Tts tts, long[] peakOut) {
        DeviceProfile d0 = new DeviceProfile(ctx);
        final long startAvail = d0.availMb;
        long lowest = startAvail;
        StringBuilder b = new StringBuilder();

        boolean ttsReady = tts != null && tts.isReady();
        boolean speaking = false;
        if (ttsReady) {
            speaking = tts.speak("共存压测：正在朗读这一句，同时后台在合成一段音乐。");
        }

        final byte[][] out = new byte[1][];
        final String[] err = new String[1];
        final long[] cost = new long[2];
        Thread music = new Thread(new Runnable() {
            @Override
            public void run() {
                long t0 = System.currentTimeMillis();
                try {
                    MusicSynth.Spec sp = MusicSynth.fromPrompt("轻快的电子音乐", 8, 42);
                    out[0] = MusicSynth.wav(sp);
                } catch (Throwable t) {
                    err[0] = String.valueOf(t.getMessage());
                }
                cost[0] = System.currentTimeMillis() - t0;
            }
        }, "stress-music");
        music.start();

        long t0 = System.currentTimeMillis();
        long spokeMs = 0;
        while (music.isAlive() || (ttsReady && tts.isSpeaking())) {
            DeviceProfile d = new DeviceProfile(ctx);
            if (d.availMb > 0 && d.availMb < lowest) lowest = d.availMb;
            if (ttsReady && tts.isSpeaking()) spokeMs = System.currentTimeMillis() - t0;
            if (System.currentTimeMillis() - t0 > 120000L) break;
            try {
                Thread.sleep(120);
            } catch (InterruptedException ignored) {
                break;
            }
        }
        try {
            music.join(5000);
        } catch (Throwable ignored) {
        }
        DeviceProfile dEnd = new DeviceProfile(ctx);
        if (dEnd.availMb > 0 && dEnd.availMb < lowest) lowest = dEnd.availMb;
        peakOut[0] = Math.max(0, startAvail - lowest);

        if (!ttsReady) {
            b.append("  朗读：没跑 — ").append(tts == null ? "界面上还没建 TTS" : "系统语音引擎没就绪")
                    .append("（这条不算压测失败，是这台机器没有可用的中文语音引擎）\n");
        } else if (!speaking) {
            b.append("  朗读：没能开口（TTS 就绪但 speak 返回失败）")
                    .append(tts.info() == null ? "" : "，引擎：" + tts.info()).append("\n");
        } else {
            b.append("  朗读：真念了 ").append(String.format(Locale.US, "%.1f", spokeMs / 1000.0)).append(" 秒")
                    .append("（").append(tts.info() == null ? "引擎未知" : tts.info()).append("）\n");
        }
        if (err[0] != null) {
            b.append("  音乐：失败 —— ").append(err[0]).append("\n");
        } else if (out[0] != null) {
            b.append("  音乐：成功生成 ").append(out[0].length / 1024).append(" KB（8 秒 44.1kHz 立体声），耗时 ")
                    .append(cost[0]).append(" 毫秒\n");
        } else {
            b.append("  音乐：没出结果（超时或异常）\n");
        }
        b.append("  内存：起始可用 ").append(startAvail).append(" MB → 最低 ").append(lowest)
                .append(" MB，两条同时跑峰值吃掉 ").append(peakOut[0]).append(" MB\n");
        return b.toString();
    }

    /** 拼整份报告并落日志。 */
    public static String report(Context ctx, Prefs p, Tts tts) {
        DeviceProfile dp = new DeviceProfile(ctx);
        StringBuilder b = new StringBuilder();
        b.append("=== 共存压测（能真跑的两路真跑，吃原生库的三路只算准入）===\n");
        b.append("时间：").append(new java.text.SimpleDateFormat("yyyy-MM-dd HH:mm:ss", Locale.CHINA)
                .format(new java.util.Date())).append("\n");
        b.append("机器：总 ").append(dp.totalMb).append(" MB · 可用 ").append(dp.availMb)
                .append(" MB · ").append(dp.cores).append(" 核\n\n");

        List<Lane> ls = lanes(ctx, p);
        b.append("一、这五路各自要吃多少（数字来源逐条写明）\n");
        long known = 0;
        int unknown = 0;
        for (Lane l : ls) {
            b.append("  ").append(l.name).append("：");
            if (l.needMb > 0) {
                b.append(l.needMb).append(" MB");
                known += l.needMb;
            } else if (l.needMb == 0) {
                b.append("不占本进程大内存");
            } else {
                b.append("估不了");
                unknown++;
            }
            b.append("\n      依据 ").append(l.basis).append("\n");
            if (l.state != null && l.state.length() > 0) b.append("      ").append(l.state).append("\n");
        }
        long quota = dp.availMb - MemPlan.RESERVE_MB;
        b.append("\n二、对账（可用内存减系统与自身预留 ").append(MemPlan.RESERVE_MB).append(" MB）\n");
        b.append("  额度 ").append(quota).append(" MB · 已知这几路加起来 ").append(known).append(" MB");
        if (unknown > 0) b.append("（另有 ").append(unknown).append(" 路没装模型，估不了，实际总和会更大）");
        b.append("\n");
        if (known <= quota) {
            b.append("  结论：算得出来的这几路一起起得下，还剩 ").append(quota - known).append(" MB 余量。\n");
        } else {
            b.append("  结论：起不下，差 ").append(known - quota).append(" MB。\n");
            b.append("  真要一起用，按这个顺序退：① 图片生成（一次性任务，用完就该释放）→ ")
                    .append("② 语音识别（转写完就卸）→ ③ 聊天（核心，最后才动）。\n");
            b.append("  注意：这三路都要原生库，真实共存时谁先失败、失败后能不能恢复，必须上 arm64 真机跑一遍才算数。\n");
        }

        b.append("\n三、真跑：语音合成 + 音乐合成同时进行（这两路不依赖原生库，任何机器都能跑）\n");
        long[] peak = new long[1];
        b.append(live(ctx, p, tts, peak));
        DeviceProfile after = new DeviceProfile(ctx);
        b.append("  跑完可用 ").append(after.availMb).append(" MB（起始 ").append(dp.availMb).append(" MB）——");
        long back = after.availMb - (dp.availMb - peak[0]);
        if (back >= 8) {
            b.append("比最低点回涨了 ").append(back).append(" MB，用完能放开。\n");
        } else if (back >= -8) {
            b.append("和最低点持平（差 ").append(Math.abs(back)).append(" MB 以内，属采样波动），用完能放开。\n");
        } else {
            b.append("比最低点还低 ").append(-back).append(" MB，可能有东西没释放。\n");
        }

        b.append("\n四、还没验到的\n");
        b.append("  聊天 / 语音识别 / 本地图片生成这三路的真实共存结果没验：它们都要 arm64 原生库，")
                .append("x86 模拟器上一加载就在原生层崩（SIGILL），测不出来。")
                .append("这三路的数字目前是「按真实文件与现有公式算」的准入账，不是实测。\n");

        String out = b.toString();
        App.append(LOG, out);
        return out;
    }
}
