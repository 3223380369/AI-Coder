package com.codeagent.local;

import java.io.BufferedReader;
import java.io.File;
import java.io.InputStreamReader;
import java.util.ArrayList;
import java.util.List;
import java.util.Locale;

/**
 * 手机端本地音乐生成：跑真正的大模型，不是规则合成。
 *
 * 引擎是 audio.cpp 的命令行（arm64/x86_64 交叉编译进安装包，按原生库目录执行），
 * 模型是 MusicGen Small（0.4B，文本生音乐，EnCodec 32kHz 解码）。选它是因为
 * ACE Music 那套 4.9GB / 峰值 13GB 只有电脑跑得动，手机跑不动。
 *
 * 和本地出图（ImageLocal）同一套做法：从 nativeLibraryDir 直接执行 lib*.so，
 * 不经容器、不额外解压。
 */
public class MusicLocal {

    /** 打包进安装包的名字：安卓只允许从原生库目录执行代码，所以以 .so 结尾。 */
    public static final String BIN = "libaudiocppcli.so";

    /** MusicGen 支持的时长上限（0.1–30 秒，按 EnCodec 50fps 对齐）。 */
    public static final int MAX_SECONDS = 30;

    /** Stable Audio 3 Small 上限 2 分钟。 */
    public static final int MAX_SECONDS_SA3 = 120;

    /**
     * 当前正在跑的音乐引擎进程。
     *
     * <p>和出图同一个毛病：音乐也是提示词直通，不走模型那套取消，
     * 点界面「停止」杀不掉引擎进程，只能等它跑完或杀 App。</p>
     */
    private static volatile Process current;

    /** 上一轮是不是被用户点「停止」掐掉的。用来说明回执，别把它报成引擎故障。 */
    private static volatile boolean cancelled;

    /** 现在有没有在跑音乐引擎（界面判断要不要提示「已停止」用）。 */
    public static boolean isRunning() {
        return current != null;
    }

    /** 停掉正在跑的音乐引擎（没有在跑就什么都不做）。 */
    public static void cancel() {
        Process p = current;
        if (p == null) return;
        cancelled = true;
        try {
            p.destroyForcibly();
        } catch (Throwable ignored) {
        }
    }

    // ---- 引擎里注册的家族名（这些字符串是从 libaudiocppcli.so 里搜出来的，不是编的）----
    public static final String FAM_STABLE_AUDIO = "stable_audio";
    public static final String FAM_MUSICGEN     = "musicgen";
    public static final String FAM_ACESTEP      = "acestep";
    public static final String FAM_YUE2         = "yue2";
    public static final String FAM_MUSIC3       = "music3";
    public static final String FAM_HEARTMULA    = "heartmula";
    /** 认不出属于哪一族。这种不传 --family，改传 --model-spec-override embedded 让引擎自己认。 */
    public static final String FAM_AUTO         = "auto";

    /**
     * 按文件名认家族。
     *
     * <p>以前这里只有两个分支：名字里带 stable-audio 就 stable_audio，其余一律 musicgen。
     * 后果是把 ACE-Step / YuE2 / MiniMax-Music3 / HeartMuLa 的权重全当 MusicGen 去加载，
     * 引擎必然报错，用户于是只能一直用同一个模型——「音乐换不了」的病根在这，不在模型本身。
     * 现在按引擎真正注册的家族分，认不出来就明确标 auto，绝不硬塞一个名字。</p>
     */
    public static String familyOf(File f) {
        String n = f == null ? "" : f.getName().toLowerCase(Locale.US);
        if (n.contains("stable-audio") || n.contains("stable_audio") || n.startsWith("sa3")) return FAM_STABLE_AUDIO;
        if (n.contains("musicgen")) return FAM_MUSICGEN;
        if (n.contains("acestep") || n.contains("ace-step") || n.contains("ace_step")
                || n.contains("ace-music") || n.contains("ace_music")) return FAM_ACESTEP;
        if (n.contains("yue2") || n.contains("yue-2") || n.contains("yue_2")) return FAM_YUE2;
        if (n.contains("music3") || n.contains("minimax-music") || n.contains("minimax_music")) return FAM_MUSIC3;
        if (n.contains("heartmula") || n.contains("heart-mula")) return FAM_HEARTMULA;
        return FAM_AUTO;
    }

    /** 这个名字像不像音乐权重（自动挑模型用，和 familyOf 用同一套词表，避免两处判定不一致）。 */
    public static boolean isMusicName(String name) {
        String n = name == null ? "" : name.toLowerCase(Locale.US);
        if (!n.endsWith(".gguf")) return false;
        return n.contains("stable-audio") || n.contains("stable_audio") || n.startsWith("sa3")
                || n.contains("musicgen")
                || n.contains("acestep") || n.contains("ace-step") || n.contains("ace_step")
                || n.contains("ace-music") || n.contains("ace_music")
                || n.contains("yue2") || n.contains("yue-2") || n.contains("yue_2")
                || n.contains("music3") || n.contains("minimax-music") || n.contains("minimax_music")
                || n.contains("heartmula") || n.contains("heart-mula");
    }

    /** 回执里写真实引擎名，别笼统写一句 audio.cpp 糊过去。 */
    public static String engineName(String family) {
        if (FAM_STABLE_AUDIO.equals(family)) return "stable-audio-3";
        if (FAM_MUSICGEN.equals(family)) return "musicgen";
        if (FAM_ACESTEP.equals(family)) return "ACE-Step 1.5";
        if (FAM_YUE2.equals(family)) return "YuE2";
        if (FAM_MUSIC3.equals(family)) return "MiniMax-Music3";
        if (FAM_HEARTMULA.equals(family)) return "HeartMuLa";
        return "引擎按 GGUF 内嵌 spec 自识别";
    }

    /** 走扩散、吃 --num-inference-steps 的家族；自回归那几族传这个参数没有意义。 */
    public static boolean isDiffusion(String family) {
        return FAM_STABLE_AUDIO.equals(family) || FAM_ACESTEP.equals(family);
    }

    /**
     * 这个家族的单段上限（秒）。
     * musicgen 受 EnCodec 50fps 限制是 30 秒硬上限；其余按实现给 120 秒。
     * auto 也按 120 放行——引擎自己会按模型能力裁，回执里的秒数是按 wav 头算的真实值，
     * 所以放宽不会变成说假话（真被裁短了，回执写的就是裁短后的长度）。
     */
    public static int maxSeconds(String family) {
        if (FAM_MUSICGEN.equals(family)) return MAX_SECONDS;
        return MAX_SECONDS_SA3;
    }

    public static File binary() {
        android.content.Context c = App.ctx();
        if (c == null) return null;
        File f = new File(c.getApplicationInfo().nativeLibraryDir, BIN);
        return f.exists() ? f : null;
    }

    /** 用户填的模型优先；没填就在「音乐专用目录」里找名字像 musicgen / stable-audio 的 gguf，不拿别的模型凑数。 */
    public static File model(Prefs p) {
        return model(p, 0);
    }

    /**
     * wantSeconds > 30 时优先挑能跑长曲的 stable-audio；否则优先挑更快的 musicgen。
     * 两个家族都在就不互相抢，按需求挑。
     */
    public static File model(Prefs p, int wantSeconds) {
        String m = p.str(Prefs.K_MUSIC_LOCAL_MODEL, "").trim();
        if (m.length() > 0) {
            File f = new File(m);
            return f.isFile() ? f : null;
        }
        android.content.Context c = App.ctx();
        if (c == null) return null;
        List<File> dirs = new ArrayList<File>();
        dirs.add(new File(c.getFilesDir(), "models/music"));
        dirs.add(new File(c.getExternalFilesDir(null), "models/music"));
        dirs.add(ModelDir.dir(c));
        File anyHit = null;
        File want = null;
        for (File d : dirs) {
            for (File f : listModels(d)) {
                if (anyHit == null) anyHit = f;
                String fam = familyOf(f);
                boolean longOk = !FAM_MUSICGEN.equals(fam);
                if (wantSeconds > MAX_SECONDS ? longOk : !longOk) {
                    if (want == null || f.length() < want.length()) want = f;
                }
            }
        }
        return want != null ? want : anyHit;
    }

    /** 递归列出目录下的音乐 gguf（按名字筛，避免误用语言模型）。 */
    private static List<File> listModels(File dir) {
        List<File> out = new ArrayList<File>();
        if (dir == null || !dir.isDirectory()) return out;
        File[] fs = dir.listFiles();
        if (fs == null) return out;
        for (File f : fs) {
            if (f.isDirectory()) {
                out.addAll(listModels(f));
                continue;
            }
            if (isMusicName(f.getName())) out.add(f);
        }
        return out;
    }

    private static File find(File dir) {
        if (dir == null || !dir.isDirectory()) return null;
        File[] fs = dir.listFiles();
        if (fs == null) return null;
        File best = null;
        for (File f : fs) {
            if (f.isDirectory()) {
                File sub = find(f);
                if (sub != null) return sub;
                continue;
            }
            if (!isMusicName(f.getName())) continue;
            if (best == null || f.length() > best.length()) best = f;
        }
        return best;
    }

    /** 用户在设置里填了路径、但那个文件其实不在时，报错要指向那条路径，别含糊说「还没有模型」。 */
    private static String pathMiss(Prefs p) {
        String m = p == null ? "" : p.str(Prefs.K_MUSIC_LOCAL_MODEL, "").trim();
        if (m.length() == 0) return "";
        if (new File(m).isFile()) return "";
        return "设置里填的音乐模型路径不存在：" + m + "（把这格清空就自动在 models/music 与模型目录里找）";
    }

    public static String ready(Prefs p) {
        if (binary() == null) return "这个安装包没带手机本地音乐引擎（libaudiocppcli.so 不在）";
        if (model(p) == null) {
            String miss = pathMiss(p);
            if (miss.length() > 0) return miss;
            return "还没有音乐模型文件：把 stable-audio-3 / ACE-Step / YuE2 / MiniMax-Music3 / HeartMuLa "
                    + "其中任意一份 .gguf 放进手机 models/music 目录，或在设置里填绝对路径";
        }
        return "";
    }

    public static boolean available(Prefs p) {
        return ready(p).length() == 0;
    }

    /** 结果：ok / file / bytes / seconds / error / engine / elapsedMs */
    public static Result generate(Workspace ws, Prefs p, String prompt, int seconds) {
        cancelled = false;
        Result r = new Result();
        r.engine = "audio.cpp";
        File bin = binary();
        if (bin == null) {
            r.error = "这个安装包里没带手机本地音乐引擎";
            return r;
        }
        File m = model(p, seconds);
        if (m == null) {
            String miss = pathMiss(p);
            r.error = miss.length() > 0 ? miss
                    : "没有音乐模型文件：把 .gguf 放进手机 models/music 目录，或在设置里填绝对路径";
            return r;
        }
        String pt = prompt == null ? "" : prompt.trim();
        if (pt.length() == 0) {
            r.error = "提示词是空的";
            return r;
        }
        String fam = familyOf(m);
        r.engine = "audio.cpp · " + engineName(fam);
        int maxSec = maxSeconds(fam);
        int sec = seconds <= 0 ? 10 : Math.min(maxSec, Math.max(1, seconds));
        int threads = Math.max(0, p.i(Prefs.K_MUSIC_LOCAL_THREADS, 0));

        String stamp = new java.text.SimpleDateFormat("yyyyMMdd-HHmmss", Locale.CHINA)
                .format(new java.util.Date());
        String name = "music-" + stamp + ".wav";
        File out = ws.resolve(name);
        if (out == null) {
            r.error = "文件名不合法";
            return r;
        }
        if (out.exists()) out.delete();

        List<String> cmd = new ArrayList<String>();
        cmd.add(bin.getAbsolutePath());
        cmd.add("--task");
        cmd.add("gen");
        // 认得出家族就显式告诉引擎；认不出就不猜，改让引擎读 GGUF 里内嵌的 model spec。
        // 以前不管什么模型都塞一个 --family musicgen，等于硬把 ACE-Step / YuE2 的权重当 MusicGen 读，
        // 引擎报错后用户只会看到「生成失败」，还以为是没有别的音乐模型可用。
        if (FAM_AUTO.equals(fam)) {
            cmd.add("--model-spec-override");
            cmd.add("embedded");
        } else {
            cmd.add("--family");
            cmd.add(fam);
        }
        cmd.add("--model");
        cmd.add(m.getAbsolutePath());
        cmd.add("--backend");
        cmd.add(p.str(Prefs.K_MUSIC_LOCAL_BACKEND, "cpu"));
        if (threads > 0) {
            cmd.add("--threads");
            cmd.add(String.valueOf(threads));
        }
        if (isDiffusion(fam)) {
            int steps = p.i(Prefs.K_MUSIC_LOCAL_STEPS, 8);
            if (steps < 1) steps = 8;
            cmd.add("--num-inference-steps");
            cmd.add(String.valueOf(steps));
        }
        cmd.add("--text");
        cmd.add(pt);
        cmd.add("--duration-seconds");
        cmd.add(String.valueOf(sec));
        cmd.add("--out");
        cmd.add(out.getAbsolutePath());

        long t0 = System.currentTimeMillis();
        Process proc = null;
        final StringBuilder sb = new StringBuilder();
        try {
            ProcessBuilder pb = new ProcessBuilder(cmd);
            pb.directory(ws.dir());
            pb.redirectErrorStream(true);
            pb.environment().put("LD_LIBRARY_PATH", new File(bin.getAbsolutePath()).getParent());
            proc = pb.start();
            current = proc;
            try {
                proc.getOutputStream().close();
            } catch (Throwable ignored) {
            }
            final Process fp = proc;
            Thread t = new Thread(new Runnable() {
                public void run() {
                    try {
                        BufferedReader br = new BufferedReader(new InputStreamReader(fp.getInputStream()));
                        String ln;
                        while ((ln = br.readLine()) != null) {
                            synchronized (sb) {
                                sb.append(ln).append('\n');
                                if (sb.length() > 12000) sb.delete(0, sb.length() - 8000);
                            }
                        }
                    } catch (Throwable ignored) {
                    }
                }
            });
            t.setDaemon(true);
            t.start();

            int timeoutSec = Math.max(0, p.i(Prefs.K_MUSIC_LOCAL_TIMEOUT, 0));
            if (timeoutSec > 0) {
                boolean done = proc.waitFor(timeoutSec, java.util.concurrent.TimeUnit.SECONDS);
                if (!done) {
                    proc.destroy();
                    proc.destroyForcibly();
                    out.delete();
                    r.error = "本地音乐生成超时（超过 " + timeoutSec + " 秒）。最后一段输出：\n" + tail(sb, 12);
                    return r;
                }
            } else {
                proc.waitFor();
            }
            t.join(1500);
            r.elapsedMs = System.currentTimeMillis() - t0;
            int code = proc.exitValue();
            if (code != 0) {
                out.delete();
                // 被「停止」掐掉时退出码是 137，别报成引擎崩了
                r.error = cancelled
                        ? "已按你的要求停止：音乐引擎被终止，这一轮没有产出音频（再发一次就会重跑）。"
                        : "本地音乐引擎退出码 " + code + "。输出：\n" + tail(sb, 14);
                return r;
            }
            if (!out.isFile() || out.length() < 1024) {
                out.delete();
                r.error = "引擎跑完了但没有有效音频。输出：\n" + tail(sb, 14);
                return r;
            }
            r.ok = true;
            r.file = name;
            r.bytes = out.length();
            // 回执里的「时长」按 wav 头算出来的真实秒数写，不照抄请求值：
            // 请求 15 秒、引擎只出 10 秒时（stable-audio 有自己的步长对齐），
            // 以前回执照样写 15 秒，用户一听就知道在说假话。
            int real = wavSeconds(out);
            r.seconds = real > 0 ? real : sec;
            // 音乐也一样留一份到 Download/AI码匠，文件管理器直接能播
            r.publicPath = Util.exportPublic(out);
            return r;
        } catch (Throwable e) {
            if (proc != null) {
                try {
                    proc.destroy();
                } catch (Throwable ignored) {
                }
            }
            out.delete();
            r.error = "本地音乐生成失败：" + e;
            return r;
        } finally {
            // 同上：跑完、超时被杀、用户点停止，都要放掉进程引用
            current = null;
        }
    }

    /** 读 wav 头算真实时长（秒）；不是合法 wav 就回 0。 */
    private static int wavSeconds(File f) {
        if (f == null || !f.isFile()) return 0;
        java.io.RandomAccessFile raf = null;
        try {
            raf = new java.io.RandomAccessFile(f, "r");
            byte[] h = new byte[44];
            if (raf.read(h) < 44) return 0;
            int ch = (h[22] & 0xff) | ((h[23] & 0xff) << 8);
            int sr = (h[24] & 0xff) | ((h[25] & 0xff) << 8)
                    | ((h[26] & 0xff) << 16) | ((h[27] & 0xff) << 24);
            int bits = (h[34] & 0xff) | ((h[35] & 0xff) << 8);
            long data = (h[40] & 0xff) | ((long) (h[41] & 0xff) << 8)
                    | ((long) (h[42] & 0xff) << 16) | ((long) (h[43] & 0xff) << 24);
            if (data <= 0) data = f.length() - 44;
            long per = (long) sr * Math.max(1, ch) * Math.max(8, bits) / 8L;
            if (per <= 0) return 0;
            return (int) Math.round(data / (double) per);
        } catch (Throwable t) {
            return 0;
        } finally {
            try { if (raf != null) raf.close(); } catch (Throwable ignored) { }
        }
    }

    /** 取日志最后 n 行（引擎输出很长，报错只给尾巴）。 */
    private static String tail(StringBuilder sb, int n) {
        String all;
        synchronized (sb) {
            all = sb.toString();
        }
        String[] ls = all.trim().split("\n");
        int from = Math.max(0, ls.length - n);
        StringBuilder b = new StringBuilder();
        for (int i = from; i < ls.length; i++) {
            if (b.length() > 0) b.append('\n');
            b.append(ls[i]);
        }
        return b.toString();
    }

    /** 结果结构：和 ImageGen.Result 一样简单，只在工具层用。 */
    public static class Result {
        public boolean ok;
        public String file = "";
        public long bytes;
        public int seconds;
        public String error = "";
        public String engine = "";
        public long elapsedMs;
        /** 另存到 Download/AI码匠 的路径（空=没存成，主流程不受影响）。 */
        public String publicPath = "";
    }
}
