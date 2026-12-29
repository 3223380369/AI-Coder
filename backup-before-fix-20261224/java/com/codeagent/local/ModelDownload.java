package com.codeagent.local;

import android.app.Activity;
import android.app.AlertDialog;
import android.widget.TextView;
import android.widget.Toast;

import java.io.File;

/**
 * 模型下载：一条流水线管三种模型（主模型、视觉/音频投影器、语音模型）。
 *
 * <p>流程固定：先写到同目录的「.part」临时文件 → 校验大小与文件头 → 替换正式文件。
 * 校验不过就删掉临时文件，绝不留半截坏模型；镜像站给了 HTML 错误页也在这里拦下。</p>
 */
public final class ModelDownload {

    /** 下载完成且校验通过后回调，业务方在这里写配置、卸载旧模型、刷新界面。 */
    public interface Done {
        void onReady(File dest);
    }

    private ModelDownload() {
    }

    /**
     * @param url        主下载地址
     * @param altUrl     备用地址：主地址拿到的文件不够大时自动换它再下一次，可为空
     * @param fileName   落地文件名
     * @param minBytes   小于这个字节数就判为没下完整
     * @param mustGguf   是否要求文件头必须是 GGUF（语音模型是 whisper 格式，传 false）
     * @param title      进度弹窗标题
     * @param initialText 弹窗第一行文字
     * @param failHint   失败时追加的一句提示，可为空
     * @param done       成功回调
     */
    public static void start(final Activity a, final String url, final String altUrl,
                             final String fileName, final long minBytes, final boolean mustGguf,
                             final String title, final String initialText, final String failHint,
                             final Done done) {
        final File dir = new File(a.getFilesDir(), "models");
        if (!dir.exists()) dir.mkdirs();
        final File dest = new File(dir, fileName);
        final TextView msg = new TextView(a);
        msg.setTextColor(a.getResources().getColor(R.color.text));
        msg.setTextSize(13f);
        msg.setPadding(Util.dp(a, 20), Util.dp(a, 16), Util.dp(a, 20), Util.dp(a, 16));
        msg.setText(initialText);
        final AlertDialog dlg = new AlertDialog.Builder(a)
                .setTitle(title)
                .setView(msg)
                .setCancelable(false)
                .setNegativeButton("后台继续", null)
                .create();
        dlg.show();

        new Thread(new Runnable() {
            @Override
            public void run() {
                boolean ok = false;
                String err = "";
                File tmp = new File(dir, fileName + ".part");
                try {
                    fetch(a, url, tmp, msg, fileName, "");
                    // 镜像站被限流/超时：换官方源再试一次，别因为一个域名挂掉就彻底不可用
                    if (tmp.length() < minBytes && altUrl != null && altUrl.length() > 0) {
                        if (tmp.exists()) tmp.delete();
                        err = "";
                        fetch(a, altUrl, tmp, msg, fileName, "备用源 ");
                    }
                    if (tmp.length() < minBytes) {
                        err = "文件不完整（" + Util.humanSize(tmp.length()) + "），可能被拦截或中途断开";
                    } else if (mustGguf && !Gguf.isGguf(tmp)) {
                        // 镜像站偶尔会给个 HTML 错误页 / 半截文件；名字对了但头不对，不能直接设为模型
                        err = "文件头不是 GGUF（可能被镜像站替换或截断）";
                    } else {
                        // 同名的旧文件先删掉：renameTo 遇到已存在文件的行为不可靠
                        if (dest.exists() && !dest.delete()) {
                            err = "旧文件删不掉，先手动清理再下";
                        } else if (!tmp.renameTo(dest)) {
                            err = "无法保存到目标路径";
                        } else {
                            ok = true;
                        }
                    }
                    if (!ok && tmp.exists()) tmp.delete();
                } catch (Throwable t) {
                    err = String.valueOf(t.getMessage());
                    if (tmp.exists()) tmp.delete();
                }
                final boolean okf = ok;
                String e = err;
                if (!okf && failHint != null && failHint.length() > 0) e = e + "\n" + failHint;
                final String errf = e;
                a.runOnUiThread(new Runnable() {
                    @Override
                    public void run() {
                        try {
                            dlg.dismiss();
                        } catch (Throwable ignored) {
                        }
                        if (!okf) {
                            Toast.makeText(a, "下载失败：" + errf, Toast.LENGTH_LONG).show();
                            return;
                        }
                        done.onReady(dest);
                    }
                });
            }
        }, "model-download").start();
    }

    /** 下载一次并把进度写回弹窗；任何异常都往上抛，由调用方决定是否换备用源。 */
    private static void fetch(final Activity a, String u, File tmp, final TextView msg,
                              final String fileName, final String prefix) throws Exception {
        Util.download(u, tmp, new Util.Progress() {
            @Override
            public void onProgress(final long done, final long total) {
                a.runOnUiThread(new Runnable() {
                    @Override
                    public void run() {
                        String pct = total > 0 ? (done * 100 / total) + "%" : "";
                        msg.setText(prefix + pct + "  " + Util.humanSize(done)
                                + (total > 0 ? " / " + Util.humanSize(total) : "") + "\n" + fileName);
                    }
                });
            }
        });
    }
}
