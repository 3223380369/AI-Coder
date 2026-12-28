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

    /** 用户填的模型；没填就去常见目录里找一个能用的。 */
    public static File model(Prefs p) {
        String m = p.str("image_local_model", "").trim();
        if (m.length() > 0) {
            File f = new File(m);
            return f.isFile() ? f : null;
        }
        android.content.Context c = App.ctx();
        if (c == null) return null;
        List<File> dirs = new ArrayList<File>();
        dirs.add(new File(c.getFilesDir(), "models"));
        dirs.add(new File(c.getFilesDir(), "models/sd"));
        dirs.add(new File(c.getExternalFilesDir(null), "models"));
        dirs.add(new File(c.getExternalFilesDir(null), "models/sd"));
        for (File d : dirs) {
            File hit = firstModel(d);
            if (hit != null) return hit;
        }
        return null;
    }

    private static File firstModel(File dir) {
        if (dir == null || !dir.isDirectory()) return null;
        File[] fs = dir.listFiles();
        if (fs == null) return null;
        File best = null;
        for (File f : fs) {
            if (f.isDirectory()) {
                File sub = firstModel(f);
                if (sub != null) return sub;
                continue;
            }
            String n = f.getName().toLowerCase(Locale.US);
            if (!(n.endsWith(".safetensors") || n.endsWith(".ckpt") || n.endsWith(".gguf"))) continue;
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
        return binary() != null && model(p) != null;
    }

    /** 扩散模型要求尺寸是 64 的倍数；只做对齐，不设上限。 */
    public static int align(int v, int def) {
        int x = v <= 0 ? def : v;
        x = Math.max(64, x);
        return (x / 64) * 64;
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
        int w = align(p.i("image_w", 512), 512);
        int h = align(p.i("image_h", 512), 512);
        int steps = Math.max(1, p.i("image_local_steps", 20));
        int threads = Math.max(0, p.i("image_local_threads", 0));
        long seed = new Random().nextInt(2000000000);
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
        cmd.add("--model");
        cmd.add(m.getAbsolutePath());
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
                    proc.destroy();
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
