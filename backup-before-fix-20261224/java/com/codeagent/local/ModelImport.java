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
                try {
                    String name = Util.fileNameOf(a, uri);
                    // 后缀判定必须固定语言环境：土耳其语等环境下大写 BIN 会变成「bın」，后缀判断直接失效
                    if (!name.toLowerCase(Locale.US).endsWith(suffix)) name = name + suffix;
                    File dir = new File(a.getFilesDir(), "models");
                    if (!dir.exists()) dir.mkdirs();
                    dest = new File(dir, Util.safeName(name));
                    long done = 0;
                    InputStream in = a.getContentResolver().openInputStream(uri);
                    if (in == null) {
                        err = "打不开选中的文件";
                    } else {
                        OutputStream out = new FileOutputStream(dest);
                        byte[] buf = new byte[65536];
                        int n;
                        long lastShown = 0;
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
                        out.close();
                        in.close();
                    }
                    if (err.length() == 0) {
                        if (done < minBytes) {
                            if (warnOnly) {
                                warn = "文件只有 " + Util.humanSize(done) + "，比预期小很多，可能选错了";
                            } else {
                                err = "文件太小（" + Util.humanSize(done) + "），可能选错了";
                            }
                        } else if (mustGguf && !Gguf.isGguf(dest)) {
                            // 只认真 GGUF：改后缀的压缩包一律不收，否则挂载时报错还看不出原因
                            err = "这不是 GGUF 模型文件：" + Gguf.rejectReason(dest);
                        }
                    }
                } catch (Throwable t) {
                    err = String.valueOf(t.getMessage());
                }
                // 失败不能把半截文件留在模型目录里：手机空间宝贵，而且下次打开模型列表
                // 会多出一个永远加载不起来的坏模型
                if (err.length() > 0 && dest != null && dest.exists()) {
                    try {
                        dest.delete();
                    } catch (Throwable ignored) {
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
}
