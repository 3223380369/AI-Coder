package com.codeagent.local;

import java.io.BufferedReader;
import java.io.File;
import java.io.InputStreamReader;
import java.util.ArrayList;
import java.util.List;
import java.util.Locale;
import java.util.Random;

/**
 * 手机端本地出图：和电脑版同一套东西 —— stable-diffusion.cpp 的命令行引擎，
 * 直接从安装包的原生库目录执行，不经容器，不占额外空间。
 *
 * 按「机器不受性能限制」的路线写：步数、线程、尺寸、超时全部由用户填，代码里不设天花板，
 * 只把明显不合法的值挡掉（尺寸必须是 64 的倍数且大于 0，这是模型结构决定的，不是性能限制）。
 * 没有模型就如实说没有，不拿在线图冒充本地图。
 */
public class ImageLocal {

    /** 打包进安装包时用的名字：安卓只允许从原生库目录执行代码，所以它必须以 .so 结尾。 */
    public static final String BIN = "libsdcli.so";

    public static File binary() {
        android.content.Context c = App.ctx();
        if (c == null) return null;
        File f = new File(c.getApplicationInfo().nativeLibraryDir, BIN);
        return f.exists() ? f : null;
    }

    /** 用户填的模型；没填就按扩散模型的命名特征去找，不拿聊天模型凑数。 */
    public static File model(Prefs p) {
        String m = p.str("image_local_model", "").trim();
        if (m.length() > 0) {
            File f = new File(m);
            return f.isFile() ? f : null;
        }
        android.content.Context c = App.ctx();
        if (c == null) return null;
        // 专用目录优先：models/sd 里放的基本就是扩散模型，通用 models 里九成是聊天/向量模型
        List<File> dirs = new ArrayList<File>();
        dirs.add(new File(c.getFilesDir(), "models/sd"));
        dirs.add(new File(c.getExternalFilesDir(null), "models/sd"));
        dirs.add(new File(c.getFilesDir(), "models"));
        dirs.add(ModelDir.dir(c));
        dirs.add(new File(c.getExternalFilesDir(null), "models"));
        for (File d : dirs) {
            File hit = firstModel(d, false);
            if (hit != null) return hit;
        }
        // 通用目录里再按名字认一遍（sd/flux/diffusion/sdxl 之类），认不出就返回 null，
        // 让调用方如实说「没有扩散模型」——以前会把 qwen 之类的聊天 gguf 当成扩散模型去跑。
        for (File d : dirs) {
            File hit = firstModel(d, true);
            if (hit != null) return hit;
        }
        return null;
    }

    /** 名字像不像扩散模型（sd/flux/diffusion/sdxl/sd15/sd3/turbo…）。 */
    private static boolean looksDiffusion(String n) {
        return n.contains("sd") || n.contains("diffus") || n.contains("flux")
                || n.contains("sdxl") || n.contains("stable") || n.contains("turbo")
                || n.contains("v1-5") || n.contains("v2-1") || n.contains("juggernaut")
                || n.contains("dreamshaper");
    }

    private static File firstModel(File dir, boolean nameMustMatch) {
        if (dir == null || !dir.isDirectory()) return null;
        File[] fs = dir.listFiles();
        if (fs == null) return null;
        File best = null;
        for (File f : fs) {
            if (f.isDirectory()) {
                File sub = firstModel(f, nameMustMatch);
                if (sub != null) return sub;
                continue;
            }
            String n = f.getName().toLowerCase(Locale.US);
            if (!(n.endsWith(".safetensors") || n.endsWith(".ckpt") || n.endsWith(".gguf"))) continue;
            // 聊天/向量模型的 gguf 不能当扩散模型：名字里带这些的一律排除
            if (n.endsWith(".gguf") && !looksDiffusion(n)) continue;
            if (nameMustMatch && !looksDiffusion(n)) continue;
            if (best == null || f.length() > best.length()) best = f;
        }
        return best;
    }

    public static String ready(Prefs p) {
        if (binary() == null) return "本地引擎没在安装包里（这个包没带）";
        if (android.os.Build.VERSION.SDK_INT < 29) {
            return "本地出图要安卓 10 及以上（引擎用到系统较新的接口），这台系统版本偏低。低版本可以继续用在线通道";
        }
        File m = model(p);
        if (m == null) return "还没有扩散模型文件，把模型放进手机里，在下面填绝对路径或用默认目录";
        return "";
    }

    public static boolean available(Prefs p) {
        // 以前这里只判「有二进制 + 有模型」，不看系统版本，和 ready() 两套口径：
        // 界面上写着可用、点下去才因为安卓版本低失败。现在统一走 ready()。
        return ready(p).length() == 0;
    }

    /** 兼容一个真实存在的构造：SDXL / Flux 这类要分别给扩散主干、文本编码器、VAE。 */
    private static void addIfExists(List<String> cmd, String flag, String path) {
        if (path == null) return;
        String v = path.trim();
        if (v.length() == 0) return;
        if (!new File(v).isFile()) return;
        cmd.add(flag);
        cmd.add(v);
    }

    /** 扩散模型要求尺寸是 64 的倍数；只做对齐，不设上限。 */
    public static int align(int v, int def) {
        int x = v <= 0 ? def : v;
        x = Math.max(64, x);
        return (x / 64) * 64;
    }

    /**
     * 默认出图边长按这台机器的内存现算，不写死 512。
     * 实测这台 6 GB / 6 核的机器：512×512、20 步跑了 19 分钟还没出图，只能中途停掉；
     * 384×384 能在十几分钟内落盘（开着 --vae-tiling 不会被系统杀），256×256 两分钟出。
     * 写死 512 等于默认给用户一个跑不出结果的配置。
     */
    public static int defaultSize() {
        long gb = totalRamGb();
        if (gb >= 7.5) return 512;
        if (gb >= 5) return 384;
        return 320;
    }

    /** 把内存与推荐尺寸写成一句人话，设置页和出图前的提示都用它，避免文案写死。 */
    public static String sizeAdvice() {
        double gbExact = totalRamGbExact();
        long gb = totalRamGb();
        int s = defaultSize();
        String ram = gb >= 7.5 ? "8 GB 以上" : gb >= 5 ? "6 GB 级" : "4 GB 级";
        String est = s >= 512 ? "几分钟级" : s >= 384 ? "十几分钟级" : "几分钟级";
        return "本机内存约 " + String.format(java.util.Locale.US, "%.1f", gbExact) + " GB（" + ram
                + "），纯 CPU 出图推荐 " + s + "×" + s + "，耗时约" + est
                + "；实测 6 GB 机器上 512×512、20 步跑 19 分钟还没出图，别硬上。"
                + "想要几十秒出图，换 sd-turbo / LCM 这类 4 步模型并让步数填 4。";
    }

    private static double totalRamGbExact() {
        try {
            android.content.Context c = App.ctx();
            if (c == null) return 0;
            android.app.ActivityManager am = (android.app.ActivityManager)
                    c.getSystemService(android.content.Context.ACTIVITY_SERVICE);
            if (am == null) return 0;
            android.app.ActivityManager.MemoryInfo mi = new android.app.ActivityManager.MemoryInfo();
            am.getMemoryInfo(mi);
            return mi.totalMem / (1024.0 * 1024.0 * 1024.0);
        } catch (Throwable ignored) {
            return 0;
        }
    }

    private static long totalRamGb() {
        return (long) totalRamGbExact();
    }

    public static ImageGen.Result generate(Workspace ws, Prefs p, String prompt) {
        ImageGen.Result r = new ImageGen.Result();
        r.via = "local";
        File bin = binary();
        if (bin == null) {
            r.error = "这个安装包里没带本地出图引擎";
            return r;
        }
        File m = model(p);
        if (m == null) {
            r.error = "没有扩散模型文件：请把 .safetensors / .ckpt / .gguf 模型放进手机的 models 目录，或在设置里填绝对路径";
            return r;
        }
        String pt = prompt == null ? "" : prompt.trim();
        if (pt.length() == 0) {
            r.error = "提示词是空的";
            return r;
        }
        int w = align(p.i("image_w", defaultSize()), 512);
        int h = align(p.i("image_h", defaultSize()), 512);
        int steps = Math.max(1, p.i("image_local_steps", 20));
        int threads = Math.max(0, p.i("image_local_threads", 0));
        // 种子：设置里填了就用它（同提示词可复现），填 -1 或留空才随机。
        // 以前完全忽略设置、每次自己随机，和「同设置同结果」的承诺不符。
        int seedCfg = p.i("image_local_seed", -1);
        long seed = seedCfg >= 0 ? seedCfg : new Random().nextInt(2000000000);
        String neg = p.str("image_local_negative", "").trim();

        String stamp = new java.text.SimpleDateFormat("yyyyMMdd-HHmmss", Locale.CHINA)
                .format(new java.util.Date());
        String name = "image-" + stamp + ".png";
        File out = ws.resolve(name);
        if (out == null) {
            r.error = "文件名不合法";
            return r;
        }

        List<String> cmd = new ArrayList<String>();
        cmd.add(bin.getAbsolutePath());
        // SDXL / Flux 不能只传一个 --model：主权重、文本编码器、VAE 是分开的文件。
        // 用户在设置里填了这些就用它们；一个都没填才退回单文件模式。
        String diffusion = p.str("image_local_diffusion", "").trim();
        if (diffusion.length() > 0 && new File(diffusion).isFile()) {
            cmd.add("--diffusion-model");
            cmd.add(diffusion);
        } else {
            cmd.add("--model");
            cmd.add(m.getAbsolutePath());
        }
        addIfExists(cmd, "--clip_l", p.str("image_local_clip_l", ""));
        addIfExists(cmd, "--clip_g", p.str("image_local_clip_g", ""));
        addIfExists(cmd, "--t5xxl", p.str("image_local_t5xxl", ""));
        // Z-Image / Qwen-Image / MOSS 这类 DiT 不用 CLIP+T5，而是用一个 LLM 当文本编码器（Qwen3-4B / Qwen3-VL）。
        addIfExists(cmd, "--llm", p.str("image_local_llm", ""));
        String loraDir = p.str("image_local_lora_dir", "").trim();
        if (loraDir.length() > 0 && new File(loraDir).isDirectory()) {
            cmd.add("--lora-model-dir");
            cmd.add(loraDir);
        }
        String vae = p.str("image_local_vae", "").trim();
        if (vae.length() > 0) {
            cmd.add("--vae");
            cmd.add(vae);
        }
        cmd.add("--prompt");
        cmd.add(pt);
        if (neg.length() > 0) {
            cmd.add("--negative-prompt");
            cmd.add(neg);
        }
        cmd.add("--width");
        cmd.add(String.valueOf(w));
        cmd.add("--height");
        cmd.add(String.valueOf(h));
        cmd.add("--steps");
        cmd.add(String.valueOf(steps));
        cmd.add("--seed");
        cmd.add(String.valueOf(seed));
        String sampler = p.str("image_local_sampler", "").trim();
        if (sampler.length() > 0) {
            cmd.add("--sampling-method");
            cmd.add(sampler);
        }
        if (threads > 0) {
            cmd.add("--threads");
            cmd.add(String.valueOf(threads));
        }
        // VAE 解码是整条链里最吃内存的一步：512×512 在 6 GB 设备上会被系统直接杀掉
        // （实测：采样 779 s 跑完，VAE 阶段进程消失、没有产物）。分块解码后同样的图能出，
        // 384×384 全流程 658 s 落盘成功，所以这里固定开 tiling，用一点速度换「不会白跑」。
        cmd.add("--vae-tiling");
        cmd.add("-o");
        cmd.add(out.getAbsolutePath());

        Process proc = null;
        StringBuilder tail = new StringBuilder();
        try {
            ProcessBuilder pb = new ProcessBuilder(cmd);
            pb.directory(ws.dir());
            pb.redirectErrorStream(true);
            pb.environment().put("LD_LIBRARY_PATH",
                    new File(bin.getAbsolutePath()).getParent());
            proc = pb.start();
            try {
                proc.getOutputStream().close();
            } catch (Throwable ignored) {
            }
            final Process fp = proc;
            final StringBuilder sb = new StringBuilder();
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
            int timeoutSec = Math.max(0, p.i("image_local_timeout", 0));
            if (timeoutSec > 0) {
                boolean done = proc.waitFor(timeoutSec, java.util.concurrent.TimeUnit.SECONDS);
                if (!done) {
                    // 扩散引擎收到普通终止信号常常不退出，会留一个跑满 CPU 的进程。
                    proc.destroy();
                    proc.destroyForcibly();
                    synchronized (sb) {
                        tail = new StringBuilder(sb);
                    }
                    out.delete();
                    r.error = "本地出图超时（超过 " + timeoutSec + " 秒）。最后一段输出：\n" + lastLines(tail, 12);
                    return r;
                }
            } else {
                proc.waitFor();
            }
            t.join(1500);
            int code = proc.exitValue();
            synchronized (sb) {
                tail = new StringBuilder(sb);
            }
            if (code != 0) {
                out.delete();
                r.error = "本地引擎退出码 " + code + "。输出：\n" + lastLines(tail, 12);
                return r;
            }
            if (!out.isFile() || out.length() < 1024) {
                out.delete();
                r.error = "本地引擎跑完了但没有有效图片。输出：\n" + lastLines(tail, 12);
                return r;
            }
            r.ok = true;
            r.file = name;
            r.bytes = out.length();
            // 出图结果除了留在工作区，再往 Download/AI码匠 放一份：手机文件管理器、相册直接能看到，
            // 不用再进 App 的私有目录里翻。
            String pub = Util.exportPublic(out);
            if (pub.length() > 0) r.note = "已另存到 " + pub;
            return r;
        } catch (Throwable e) {
            if (proc != null) {
                try {
                    proc.destroy();
                } catch (Throwable ignored) {
                }
            }
            out.delete();
            r.error = "本地出图失败：" + e;
            return r;
        }
    }

    private static String lastLines(StringBuilder sb, int n) {
        String[] ls = sb.toString().trim().split("\n");
        int from = Math.max(0, ls.length - n);
        StringBuilder b = new StringBuilder();
        for (int i = from; i < ls.length; i++) {
            if (b.length() > 0) b.append('\n');
            b.append(ls[i]);
        }
        return b.toString();
    }
}
