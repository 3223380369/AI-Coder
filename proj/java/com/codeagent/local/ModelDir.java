package com.codeagent.local;

import android.content.Context;
import android.content.pm.PackageManager;
import android.os.Build;
import android.os.Environment;

import java.io.File;
import java.util.ArrayList;
import java.util.List;

/**
 * 模型存放目录。
 *
 * 以前的模型全落在 /data/data/com.codeagent.local/files/models —— 那是应用私有目录，
 * 手机自带的文件管理器、电脑 USB 都看不到，用户下了几个 G 的模型在「下载」里翻不到，
 * 会以为没下成功。
 *
 * 现在两种位置，由设置页「模型存放位置」决定：
 * 1. dl   → /sdcard/Download/gguf（公共下载文件夹下的 gguf 子目录，文件管理器直接可见）；
 * 2. priv → 应用私有目录（不用任何权限，但只有 App 自己能看）。
 *
 * 没拿到「所有文件访问权限」时，选 dl 也不会把下载搞失败：dir() 会如实退回私有目录，
 * 界面通过 describe() 把真实落点写出来。
 */
public final class ModelDir {

    /** 设置键：dl / priv。 */
    public static final String K = "models_dir";
    public static final String MODE_DL = "dl";
    public static final String MODE_PRIV = "priv";

    private ModelDir() {
    }

    /** 公共下载目录下的 gguf 目录（和用户手动塞模型的地方是同一个）。 */
    public static File dl(Context c) {
        return new File(new File(Environment.getExternalStorageDirectory(), "Download"), "gguf");
    }

    /** 应用私有模型目录（旧版本唯一位置）。 */
    public static File priv(Context c) {
        return new File(c.getFilesDir(), "models");
    }

    public static String mode(Context c) {
        if (c == null) return MODE_PRIV;
        return new Prefs(c).str(K, MODE_DL);
    }

    public static void setMode(Context c, String mode) {
        if (c == null) return;
        new Prefs(c).setStr(K, MODE_DL.equals(mode) ? MODE_DL : MODE_PRIV);
    }

    /** 有没有写入公共下载目录的权限：API30+ 看「所有文件访问」，更低版本看存储权限。 */
    public static boolean canUseDl(Context c) {
        try {
            if (Build.VERSION.SDK_INT >= 30) {
                return Environment.isExternalStorageManager();
            }
            if (c == null) return false;
            return c.checkSelfPermission("android.permission.WRITE_EXTERNAL_STORAGE")
                    == PackageManager.PERMISSION_GRANTED;
        } catch (Throwable t) {
            return false;
        }
    }

    /** 此刻真正生效的目录：设置选 dl 且有权限才用下载文件夹，否则私有目录。 */
    public static File dir(Context c) {
        if (c == null) return new File("/data/local/tmp/models");
        if (MODE_DL.equals(mode(c)) && canUseDl(c)) {
            File d = dl(c);
            if (!d.exists()) d.mkdirs();
            if (d.isDirectory() && d.canWrite()) return d;
        }
        File p = priv(c);
        if (!p.exists()) p.mkdirs();
        return p;
    }

    /** 当前生效目录是不是公共下载目录（不是就说明权限没给，或被设成私有）。 */
    public static boolean usingDl(Context c) {
        return MODE_DL.equals(mode(c)) && canUseDl(c) && dir(c).equals(dl(c));
    }

    /** 给人看的一句话：真实落点 + 为什么。 */
    public static String describe(Context c) {
        String m = mode(c);
        if (MODE_DL.equals(m)) {
            if (canUseDl(c)) {
                return "下载文件夹：" + dl(c).getAbsolutePath()
                        + "\n文件管理器 → 内部存储 → Download → gguf 就能看到下载的模型。";
            }
            return "想存到下载文件夹，但还没拿到「所有文件访问权限」，现在实际落在应用私有目录：\n"
                    + priv(c).getAbsolutePath()
                    + "\n去上面的按钮授权后，新下载的模型就会直接进 Download/gguf。";
        }
        return "应用私有目录：" + priv(c).getAbsolutePath()
                + "\n这里文件管理器看不到，也不占公共相册/下载区；想让自己能翻到就切到「下载文件夹」。";
    }

    /** 扫描用：生效目录 + 另一个目录（老文件可能在旧位置），去重、只留存在的。 */
    public static List<File> all(Context c) {
        List<File> out = new ArrayList<File>();
        if (c == null) return out;
        File a = dir(c);
        File b = usingDl(c) ? priv(c) : dl(c);
        if (a.isDirectory()) out.add(a);
        if (b.isDirectory() && !b.equals(a)) out.add(b);
        return out;
    }

    /** 把旧位置里的模型搬到当前生效目录（不覆盖同名文件，跳过非模型文件）。返回搬了几个。 */
    public static int migrate(Context c, String[] exts) {
        if (c == null) return 0;
        File to = dir(c);
        File from = to.equals(priv(c)) ? dl(c) : priv(c);
        if (!from.isDirectory() || from.equals(to)) return 0;
        File[] fs = from.listFiles();
        if (fs == null) return 0;
        int n = 0;
        for (File f : fs) {
            if (!f.isFile()) continue;
            String nm = f.getName().toLowerCase(java.util.Locale.US);
            boolean ok = false;
            for (String e : exts) if (nm.endsWith(e)) ok = true;
            if (!ok) continue;
            File dst = new File(to, f.getName());
            if (dst.exists()) continue;
            if (copy(f, dst)) {
                f.delete();
                n++;
            }
        }
        // 文件搬完必须把设置里的绝对路径一起改，否则主模型/投影器全部「文件不存在」
        if (n > 0) new Prefs(c).remapPaths(from, to);
        return n;
    }

    /** 复制；失败不留半截文件。 */
    private static boolean copy(File src, File dst) {
        java.io.FileInputStream in = null;
        java.io.FileOutputStream out = null;
        File tmp = new File(dst.getParentFile(), dst.getName() + ".migrating");
        try {
            in = new java.io.FileInputStream(src);
            out = new java.io.FileOutputStream(tmp);
            byte[] buf = new byte[262144];
            int n;
            while ((n = in.read(buf)) > 0) out.write(buf, 0, n);
            out.flush();
            out.close();
            out = null;
            in.close();
            in = null;
            if (!tmp.renameTo(dst)) {
                tmp.delete();
                return false;
            }
            return true;
        } catch (Throwable t) {
            return false;
        } finally {
            try {
                if (in != null) in.close();
            } catch (Throwable ignored) {
            }
            try {
                if (out != null) out.close();
            } catch (Throwable ignored) {
            }
            if (tmp.exists() && !dst.exists()) tmp.delete();
        }
    }
}
