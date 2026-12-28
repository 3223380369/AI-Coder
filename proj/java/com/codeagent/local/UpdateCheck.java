package com.codeagent.local;

import android.app.Activity;
import android.app.AlertDialog;
import android.content.DialogInterface;
import android.content.Intent;
import android.content.pm.PackageInfo;
import android.net.Uri;
import android.widget.TextView;

import org.json.JSONArray;
import org.json.JSONObject;

import java.io.File;
import java.util.HashMap;
import java.util.Map;

/**
 * 检查更新：直接读 GitHub Releases（仓库 3223380369/AI-Coder），不经过任何中转服务。
 *
 * <p>口径：</p>
 * <ul>
 *   <li>版本号以 APK 里的 {@code versionName} 为准，和 release 的 {@code tag_name}（去掉前缀 v）逐段比数字；</li>
 *   <li>只认「带 .apk 附件」的 release，避免把源码包当成安装包下下来；</li>
 *   <li>下载落到 {@code cache/attach}（ShareFileProvider 唯一允许的目录），再用 content:// + 
 *       application/vnd.android.package-archive 交给系统安装器；</li>
 *   <li>手动检查时即使已是最新也如实回话，自动检查只在真有新版时弹窗。</li>
 * </ul>
 */
public final class UpdateCheck {

    public static final String REPO = "3223380369/AI-Coder";
    private static final String API = "https://api.github.com/repos/" + REPO + "/releases/latest";

    private UpdateCheck() {
    }

    /** 当前安装包的 versionName。 */
    public static String currentVersion(Activity a) {
        try {
            PackageInfo pi = a.getPackageManager().getPackageInfo(a.getPackageName(), 0);
            return pi.versionName == null ? "?" : pi.versionName;
        } catch (Throwable t) {
            return "?";
        }
    }

    /** manual=true 时无论有没有新版都回话；false 时只有真的有新版才打扰用户。 */
    public static void check(final Activity a, final boolean manual) {
        if (a == null || a.isFinishing()) return;
        new Thread(new Runnable() {
            @Override
            public void run() {
                String err = null;
                String tag = null, name = null, notes = null, url = null;
                long size = 0;
                try {
                    Map<String, String> h = new HashMap<String, String>();
                    h.put("User-Agent", Util.UA);
                    h.put("Accept", "application/vnd.github+json");
                    String body = Util.httpGet(API, h, 20000, 512 * 1024);
                    if (body == null || body.length() == 0) throw new Exception("空响应");
                    JSONObject o = new JSONObject(body);
                    tag = o.optString("tag_name", "");
                    name = o.optString("name", "");
                    notes = o.optString("body", "");
                    JSONArray assets = o.optJSONArray("assets");
                    if (assets != null) {
                        for (int i = 0; i < assets.length(); i++) {
                            JSONObject as = assets.getJSONObject(i);
                            String an = as.optString("name", "");
                            if (an.toLowerCase().endsWith(".apk")) {
                                url = as.optString("browser_download_url", "");
                                size = as.optLong("size", 0);
                                break;
                            }
                        }
                    }
                } catch (Exception e) {
                    err = e.getMessage() == null ? e.getClass().getSimpleName() : e.getMessage();
                }

                final String fErr = err, fTag = tag, fName = name, fNotes = notes, fUrl = url;
                final long fSize = size;
                final String cur = currentVersion(a);
                a.runOnUiThread(new Runnable() {
                    @Override
                    public void run() {
                        if (fErr != null) {
                            if (manual) {
                                new AlertDialog.Builder(a)
                                        .setTitle("检查更新失败")
                                        .setMessage("读不到 " + REPO + " 的最新 release：\n" + fErr
                                                + "\n\n网络通的话再点一次；也可以直接在浏览器打开 "
                                                + "https://github.com/" + REPO + "/releases")
                                        .setPositiveButton("知道了", null)
                                        .show();
                            }
                            return;
                        }
                        String latest = fTag == null ? "" : fTag.replaceFirst("^[vV]", "");
                        boolean newer = cmp(latest, cur) > 0;
                        if (!newer && !manual) return;
                        if (!newer) {
                            new AlertDialog.Builder(a)
                                    .setTitle("已是最新版本")
                                    .setMessage("当前 " + cur + "，GitHub 上最新是 " + fTag
                                            + (fUrl == null ? "\n（这个 release 没带 apk 附件）" : "")
                                            + "\n\n仓库：" + REPO)
                                    .setPositiveButton("知道了", null)
                                    .show();
                            return;
                        }
                        String msg = "当前 " + cur + " → 最新 " + fTag
                                + (fName != null && fName.length() > 0 ? "（" + fName + "）" : "")
                                + "\n体积：" + (fSize > 0 ? Util.humanSize(fSize) : "未知")
                                + (fUrl == null ? "\n\n这个 release 没带 apk 附件，只能去网页下。"
                                : "\n\n下载后会交给系统安装器覆盖安装，数据和模型都不动。");
                        String note = fNotes == null ? "" : fNotes.trim();
                        if (note.length() > 0) {
                            msg += "\n\n更新说明：\n" + Util.truncate(note, 600);
                        }
                        AlertDialog.Builder b = new AlertDialog.Builder(a)
                                .setTitle("发现新版本 " + fTag)
                                .setMessage(msg)
                                .setNegativeButton("以后再说", null);
                        if (fUrl != null) {
                            b.setPositiveButton("下载并安装", new DialogInterface.OnClickListener() {
                                @Override
                                public void onClick(DialogInterface d, int w) {
                                    downloadAndInstall(a, fUrl, fTag);
                                }
                            });
                        }
                        b.show();
                    }
                });
            }
        }, "update-check").start();
    }

    /** 下载 → 交给系统安装器。落在 cache/attach，ShareFileProvider 只放行这一个目录。 */
    private static void downloadAndInstall(final Activity a, final String url, final String tag) {
        File dir = new File(a.getCacheDir(), "attach");
        if (!dir.exists()) dir.mkdirs();
        final File dest = new File(dir, "ai-coder-" + tag + ".apk");
        final TextView msg = new TextView(a);
        msg.setTextColor(a.getResources().getColor(R.color.text));
        msg.setTextSize(13f);
        msg.setPadding(Util.dp(a, 20), Util.dp(a, 16), Util.dp(a, 20), Util.dp(a, 16));
        msg.setText("准备下载…");
        final AlertDialog dlg = new AlertDialog.Builder(a)
                .setTitle("正在下载 " + tag)
                .setView(msg)
                .setCancelable(false)
                .setNegativeButton("后台继续", null)
                .create();
        dlg.show();

        new Thread(new Runnable() {
            @Override
            public void run() {
                try {
                    if (dest.exists()) dest.delete();
                    Util.download(url, dest, new Util.Progress() {
                        @Override
                        public void onProgress(final long done, final long total) {
                            a.runOnUiThread(new Runnable() {
                                @Override
                                public void run() {
                                    String p = total > 0
                                            ? (done * 100 / total) + "% · " + Util.humanSize(done) + " / " + Util.humanSize(total)
                                            : Util.humanSize(done);
                                    msg.setText("下载中 " + p);
                                }
                            });
                        }
                    });
                    a.runOnUiThread(new Runnable() {
                        @Override
                        public void run() {
                            dlg.dismiss();
                            install(a, dest);
                        }
                    });
                } catch (final Exception e) {
                    a.runOnUiThread(new Runnable() {
                        @Override
                        public void run() {
                            dlg.dismiss();
                            new AlertDialog.Builder(a)
                                    .setTitle("下载失败")
                                    .setMessage((e.getMessage() == null ? e.getClass().getSimpleName() : e.getMessage())
                                            + "\n\n可以直接在浏览器打开 https://github.com/" + REPO + "/releases 手动下。")
                                    .setPositiveButton("知道了", null)
                                    .show();
                        }
                    });
                }
            }
        }, "apk-download").start();
    }

    /** 交给系统安装器；8.0+ 必须在 manifest 里声明 REQUEST_INSTALL_PACKAGES。 */
    private static void install(Activity a, File apk) {
        try {
            Uri u = ShareFileProvider.uriFor(apk);
            Intent i = new Intent(Intent.ACTION_VIEW);
            i.setDataAndType(u, "application/vnd.android.package-archive");
            i.addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION | Intent.FLAG_ACTIVITY_NEW_TASK);
            a.startActivity(i);
        } catch (Throwable t) {
            new AlertDialog.Builder(a)
                    .setTitle("打不开安装器")
                    .setMessage("这台设备没有可用的安装器（或禁止了「安装未知应用」）："
                            + apk.getAbsolutePath() + "\n\n" + t)
                    .setPositiveButton("知道了", null)
                    .show();
        }
    }

    /** 版本比较：按 . 分段逐段比数字，缺的段当 0；非数字段按字符串比。 */
    static int cmp(String a, String b) {
        String[] x = (a == null ? "" : a).split("[.\\-+]");
        String[] y = (b == null ? "" : b).split("[.\\-+]");
        int n = Math.max(x.length, y.length);
        for (int i = 0; i < n; i++) {
            String p = i < x.length ? x[i] : "0";
            String q = i < y.length ? y[i] : "0";
            int pi = num(p), qi = num(q);
            if (pi >= 0 && qi >= 0) {
                if (pi != qi) return pi < qi ? -1 : 1;
            } else {
                int c = p.compareTo(q);
                if (c != 0) return c < 0 ? -1 : 1;
            }
        }
        return 0;
    }

    private static int num(String s) {
        if (s == null || s.length() == 0) return -1;
        for (int i = 0; i < s.length(); i++) if (!Character.isDigit(s.charAt(i))) return -1;
        try {
            return Integer.parseInt(s);
        } catch (Throwable t) {
            return -1;
        }
    }
}
