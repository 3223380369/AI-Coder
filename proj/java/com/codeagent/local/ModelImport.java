package com.codeagent.local;

import android.app.Activity;
import android.app.AlertDialog;
import android.net.Uri;
import android.widget.TextView;
import android.widget.Toast;

import java.io.File;
import java.io.FileOutputStream;
import java.io.InputStream;
import java.io.OutputStream;
import java.util.Locale;

/**
 * 模型导入：从系统文件选择器拿到的文件，复制进 App 私有的模型目录。
 *
 * <p>投影器、语音模型、子智能体模型三条导入线原来是三段几乎一样的代码，合成一条。
 * 复制过程中实时显示已拷大小（一点五 G 的投影器肉眼可见在动），拷完做大小与文件头校验，
 * 校验不过就把刚拷进去的那份删掉，绝不在模型目录里留一个永远加载不起来的坏文件。</p>
 */
public final class ModelImport {

    /** 导入完成回调。dest 一定存在；warning 非空表示「能用，但数值不对劲」。 */
    public interface Done {
        void onReady(File dest, String warning);
    }

    private ModelImport() {
    }

    /**
     * @param suffix    缺后缀时补上的后缀，如「.gguf」「.bin」
     * @param mustGguf  是否要求文件头是 GGUF（语音模型是 whisper 格式，传 false）
     * @param minBytes  小于这个字节数视为不对
     * @param warnOnly  只警告不拒绝：投影器比预期小也允许导入，其余一律拒绝
     */
    public static void copy(final Activity a, final Uri uri, String title, final String startText,
                            final String suffix, final boolean mustGguf, final long minBytes,
                            final boolean warnOnly, final Done done) {
        final TextView msg = new TextView(a);
        msg.setText(startText);
        msg.setTextColor(a.getResources().getColor(R.color.text));
        msg.setTextSize(13f);
        msg.setPadding(Util.dp(a, 20), Util.dp(a, 16), Util.dp(a, 20), Util.dp(a, 16));
        final AlertDialog dlg = new AlertDialog.Builder(a)
                .setTitle(title)
                .setView(msg)
                .setCancelable(false)
                .create();
        dlg.show();

        new Thread(new Runnable() {
            @Override
            public void run() {
                String err = "";
                String warn = "";
                File dest = null;
                File tmp = null;
                try {
                    String name = Util.fileNameOf(a, uri);
                    // 后缀判定必须固定语言环境：土耳其语等环境下大写 BIN 会变成「bın」，后缀判断直接失效
                    if (!name.toLowerCase(Locale.US).endsWith(suffix)) name = name + suffix;
                    File dir = ModelDir.dir(a);
                    if (!dir.exists()) dir.mkdirs();
                    // 用户从「下载」里挑的那份文件，很可能就是这个目录里的模型本身。
                    // 这种情况直接复用，不再复制：同一份 4G 模型在同一个目录存两遍纯属浪费，
                    // 而且真去复制时源和目标同路径，一开写流就把源文件截断了。
                    final File same = sameInDir(a, uri, dir, Util.safeName(name));
                    if (same != null) {
                        a.runOnUiThread(new Runnable() {
                            @Override
                            public void run() {
                                try {
                                    dlg.dismiss();
                                } catch (Throwable ignored) {
                                }
                                done.onReady(same, "这个文件已经在模型目录里，没有重复复制");
                            }
                        });
                        return;
                    }
                    // 先写临时文件：同名模型已经存在时绝不覆盖，拷坏了也不会连累原来那份
                    dest = unique(dir, Util.safeName(name));
                    tmp = new File(dir, dest.getName() + ".importing");
                    long done = 0;
                    InputStream in = a.getContentResolver().openInputStream(uri);
                    if (in == null) {
                        err = "打不开选中的文件";
                    } else {
                        OutputStream out = new FileOutputStream(tmp);
                        byte[] buf = new byte[65536];
                        int n;
                        long lastShown = 0;
                        try {
                            while ((n = in.read(buf)) > 0) {
                                out.write(buf, 0, n);
                                done += n;
                                // 每涨八兆刷一次，大文件也能看到在动，又不至于把界面刷爆
                                if (done - lastShown > 8L * 1024 * 1024) {
                                    lastShown = done;
                                    final String t = "正在导入… " + Util.humanSize(done) + "\n" + dest.getName();
                                    a.runOnUiThread(new Runnable() {
                                        @Override
                                        public void run() {
                                            msg.setText(t);
                                        }
                                    });
                                }
                            }
                        } finally {
                            try {
                                out.close();
                            } catch (Throwable ignored) {
                            }
                            try {
                                in.close();
                            } catch (Throwable ignored) {
                            }
                        }
                    }
                    if (err.length() == 0) {
                        if (done < minBytes) {
                            if (warnOnly) {
                                warn = "文件只有 " + Util.humanSize(done) + "，比预期小很多，可能选错了";
                            } else {
                                err = "文件太小（" + Util.humanSize(done) + "），可能选错了";
                            }
                        }
                        // 文件头校验和大小校验分开：以前体积偏小只记警告就跳过魔数检查，
                        // 一个改后缀的压缩包也能当投影器导进来。现在无论大小如何都要看文件头。
                        if (err.length() == 0 && mustGguf && !Gguf.isGguf(tmp)) {
                            err = "这不是 GGUF 模型文件：" + Gguf.rejectReason(tmp);
                        }
                    }
                    if (err.length() == 0 && !tmp.renameTo(dest)) {
                        err = "复制完但改名失败（存储空间或权限问题）";
                    }
                    // 导入成功就把文件登记进清单（校验值 + 来自「本机导入」），
                    // 之后换机、被别的软件改过、拷了一半，加载前都能一眼看出来。
                    if (err.length() == 0 && dest != null) {
                        try {
                            ModelIntegrity.record(dest, "导入：本机文件", null);
                        } catch (Throwable ignored) {
                        }
                    }
                } catch (Throwable t) {
                    err = String.valueOf(t.getMessage());
                }
                // 失败只清掉自己写的临时文件，已经存在的同名模型一律不动
                if (tmp != null && tmp.exists()) {
                    try {
                        tmp.delete();
                    } catch (Throwable ignored) {
                    }
                }
                if (err.length() > 0) {
                    if (dest != null && dest.exists()) {
                        try {
                            dest.delete();
                        } catch (Throwable ignored) {
                        }
                    }
                    dest = null;
                }
                final String errf = err;
                final String warnf = warn;
                final File destf = dest;
                a.runOnUiThread(new Runnable() {
                    @Override
                    public void run() {
                        try {
                            dlg.dismiss();
                        } catch (Throwable ignored) {
                        }
                        if (destf == null || errf.length() > 0) {
                            Toast.makeText(a, "导入失败：" + (errf.length() > 0 ? errf : "没拿到文件"),
                                    Toast.LENGTH_LONG).show();
                            return;
                        }
                        done.onReady(destf, warnf);
                    }
                });
            }
        }, "model-import").start();
    }

    /**
     * 选中的文件是不是模型目录里已有的那一份：同名、同大小、头 16KB 一致就认定是同一个文件。
     * 认定成立就不复制，直接把它当结果返回——否则同一份 4G 模型会在同一个目录里存两遍。
     */
    private static File sameInDir(Activity a, Uri uri, File dir, String name) {
        File f = new File(dir, name);
        if (!f.isFile() || f.length() == 0) return null;
        InputStream in = null;
        java.io.FileInputStream fi = null;
        try {
            long size = -1;
            android.database.Cursor cu = a.getContentResolver().query(uri, null, null, null, null);
            if (cu != null) {
                int idx = cu.getColumnIndex(android.provider.OpenableColumns.SIZE);
                if (cu.moveToFirst() && idx >= 0 && !cu.isNull(idx)) size = cu.getLong(idx);
                cu.close();
            }
            if (size > 0 && size != f.length()) return null;
            in = a.getContentResolver().openInputStream(uri);
            if (in == null) return null;
            fi = new java.io.FileInputStream(f);
            byte[] x = new byte[16384];
            byte[] y = new byte[16384];
            int nx = readFully(in, x);
            int ny = readFully(fi, y);
            if (nx <= 0 || nx != ny) return null;
            for (int i = 0; i < nx; i++) if (x[i] != y[i]) return null;
            return f;
        } catch (Throwable t) {
            return null;
        } finally {
            try {
                if (in != null) in.close();
            } catch (Throwable ignored) {
            }
            try {
                if (fi != null) fi.close();
            } catch (Throwable ignored) {
            }
        }
    }

    private static int readFully(InputStream in, byte[] buf) throws java.io.IOException {
        int got = 0;
        while (got < buf.length) {
            int n = in.read(buf, got, buf.length - got);
            if (n <= 0) break;
            got += n;
        }
        return got;
    }

    /** 同名不覆盖：已经有一份就叫「名字(2).gguf」，绝不拿新文件去顶掉旧模型。 */    private static File unique(File dir, String name) {
        File f = new File(dir, name);
        if (!f.exists()) return f;
        String base = name, ext = "";
        int dot = name.lastIndexOf('.');
        if (dot > 0) {
            base = name.substring(0, dot);
            ext = name.substring(dot);
        }
        for (int i = 2; i < 1000; i++) {
            f = new File(dir, base + "(" + i + ")" + ext);
            if (!f.exists()) return f;
        }
        return new File(dir, base + "_" + System.currentTimeMillis() + ext);
    }
}
