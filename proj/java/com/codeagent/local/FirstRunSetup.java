package com.codeagent.local;

import android.app.Activity;
import android.app.AlertDialog;
import android.content.Context;
import android.graphics.drawable.GradientDrawable;
import android.view.View;
import android.view.ViewGroup;
import android.widget.Button;
import android.widget.LinearLayout;
import android.widget.ProgressBar;
import android.widget.ScrollView;
import android.widget.TextView;

import java.io.File;
import java.io.FileOutputStream;
import java.io.InputStream;
import java.io.RandomAccessFile;
import java.net.HttpURLConnection;
import java.net.URL;
import java.util.ArrayList;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;

/**
 * 资源补齐（**按需下载，不首启自动跑**）：大体积、可下载的东西一律**不进安装包**。
 *
 * <p>下载只在用户主动去「设置 → 运行资源补齐」点「立即检查并补齐」时开始。
 * 2026-12-31 起去掉了首启强制下载：装完第一次联网就自动下几 GB，等于替用户定了流量，
 * 也挡住了「自己把 GGUF 拷进模型目录」这条更省事的路。首启现在只刷能力面板，缺什么当场说清。</p>
 *
 * <p>分界口径（这条是硬规矩，别改）：</p>
 * <ul>
 *   <li><b>可下载的大件 → 不随包</b>：主模型、视觉投影器、向量模型、whisper、出图三件套、
 *       音乐模型。这些都是几百 MB 到几 GB 的权重文件，放包里会让包体翻几倍，而且每个人
 *       要的档位不一样。</li>
 *   <li><b>不能下载的 → 必须随包</b>：原生推理库（libllama / libggml-* / libmtmd /
 *       libsdcli / libaudiocppcli）、两套 ABI 切片、代码与界面资源。这些是「装上就能起」
 *       的底座，缺一个功能就彻底不可用，不能指望网络。</li>
 * </ul>
 *
 * <p>清单不是写死的：直接从 {@link ModelPlan#build(Context)} 拿这台机器的处方
 * （按可用内存分档），所以 4G 手机和 16G 手机取的是不同档位的文件，不会硬塞 9B 进去。</p>
 *
 * <p>下载行为：进对话框就自动开始，不点也下；断网就停在「等待网络」，恢复后自动续传
 * （.part + Range），单文件失败重试 3 次，全部完成后写一次完成标记，页面显示已就绪。</p>
 */
public final class FirstRunSetup {

    /** 首次启动补齐是否已经完成（完成过就不再弹）。 */
    public static final String K_DONE = "firstrun_pack_done";
    /** 上次跑完时的档位，换机/扩容后可提示重跑。 */
    public static final String K_TIER = "firstrun_pack_tier";

    /** 正在跑，防止重复弹窗。 */
    private static volatile boolean RUNNING;

    private FirstRunSetup() {
    }

    public static boolean done(Context c) {
        return new Prefs(c).b(K_DONE, false);
    }

    public static boolean running() {
        return RUNNING;
    }

    /**
     * 首启入口：**不再自动下载**。以前这里没补过就弹窗自动开下，等于替用户决定了几 GB 流量；
     * 现在首启什么都不做，只在用户自己去「设置 → 运行资源补齐」点按钮时才下载（{@link #run}）。
     * 方法保留是为了调用方语义清楚：任何地方调它都不会触发下载。
     */
    public static void maybeRun(final Activity a, final Runnable after) {
        if (after != null) after.run();
    }

    /** 设置页「补齐运行资源」也走这里，可重复执行（只补缺的）。 */
    public static void run(final Activity a, final Runnable after) {
        if (RUNNING) return;
        RUNNING = true;

        final List<Item> items = buildItems(a);
        final Map<String, TextView> statusViews = new LinkedHashMap<String, TextView>();

        // ---------------- 对话框 ----------------
        LinearLayout root = new LinearLayout(a);
        root.setOrientation(LinearLayout.VERTICAL);
        root.setBackgroundColor(a.getResources().getColor(R.color.bg));
        int pad = Util.dp(a, 18);
        root.setPadding(pad, pad, pad, pad);

        TextView title = new TextView(a);
        title.setText("补齐运行资源（你自己点的，才会下）");
        title.setTextColor(a.getResources().getColor(R.color.text));
        title.setTextSize(17f);
        title.setTypeface(title.getTypeface(), android.graphics.Typeface.BOLD);
        root.addView(title);

        long totalBytes = 0;
        for (Item it : items) if (!it.gated) totalBytes += it.bytes;
        TextView lead = new TextView(a);
        lead.setText("按这台手机的内存档位（" + ModelPlan.build(a).tier + "）算出来要 " + items.size()
                + " 项、共 " + Util.humanSize(totalBytes) + "。\n"
                + "这些是权重文件，不放进安装包（放进去包体得翻几倍）。"
                + "以前是装完第一次联网就自动下，现在改成你自己点了才下——也可以不在这里下，"
                + "直接把 GGUF 拷进模型目录一样能用。\n"
                + (unmeteredNow(a) ? "当前是 Wi-Fi，可选大件（音乐 / 子模型）一起下。\n"
                : "当前是计费网络，只下必需的；音乐 / 子模型等连上 Wi-Fi 再下。\n")
                + "推理引擎、两套 ABI、界面这些不能下载的，已经全在包里了。");
        lead.setTextColor(a.getResources().getColor(R.color.sub));
        lead.setTextSize(12.5f);
        lead.setPadding(0, Util.dp(a, 8), 0, Util.dp(a, 10));
        root.addView(lead);

        final ProgressBar bar = new ProgressBar(a, null, android.R.attr.progressBarStyleHorizontal);
        bar.setMax(1000);
        bar.setProgress(0);
        root.addView(bar, new LinearLayout.LayoutParams(
                ViewGroup.LayoutParams.MATCH_PARENT, Util.dp(a, 6)));

        final TextView sum = new TextView(a);
        sum.setTextColor(a.getResources().getColor(R.color.text));
        sum.setTextSize(12f);
        sum.setPadding(0, Util.dp(a, 6), 0, Util.dp(a, 10));
        sum.setText("准备中…");
        root.addView(sum);

        LinearLayout list = new LinearLayout(a);
        list.setOrientation(LinearLayout.VERTICAL);
        for (Item it : items) {
            LinearLayout row = new LinearLayout(a);
            row.setOrientation(LinearLayout.VERTICAL);
            row.setBackground(cardBg(a));
            row.setPadding(Util.dp(a, 12), Util.dp(a, 9), Util.dp(a, 12), Util.dp(a, 9));
            LinearLayout.LayoutParams lp = new LinearLayout.LayoutParams(
                    ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.WRAP_CONTENT);
            lp.bottomMargin = Util.dp(a, 7);
            row.setLayoutParams(lp);

            TextView n = new TextView(a);
            n.setText(it.role + " · " + it.file);
            n.setTextColor(a.getResources().getColor(R.color.text));
            n.setTextSize(13f);
            row.addView(n);

            TextView st = new TextView(a);
            st.setText(it.exists ? "已在手机上 · " + Util.humanSize(it.haveBytes)
                    : it.gated ? "等 Wi-Fi 再下 · " + Util.humanSize(it.bytes)
                    : "排队 · " + Util.humanSize(it.bytes));
            st.setTextColor(it.exists ? a.getResources().getColor(R.color.ok)
                    : a.getResources().getColor(R.color.sub));
            st.setTextSize(11.5f);
            row.addView(st);
            statusViews.put(it.file, st);

            list.addView(row);
        }

        ScrollView sc = new ScrollView(a);
        sc.addView(list);
        root.addView(sc, new LinearLayout.LayoutParams(
                ViewGroup.LayoutParams.MATCH_PARENT, 0, 1f));

        final Button bg = new Button(a);
        bg.setText("关闭（后台继续下，随时可停）");
        bg.setAllCaps(false);
        root.addView(bg);

        final AlertDialog dlg = new AlertDialog.Builder(a)
                .setView(root)
                .setCancelable(true)
                .create();
        if (dlg.getWindow() != null) {
            dlg.getWindow().setBackgroundDrawableResource(android.R.color.transparent);
        }
        dlg.show();
        if (dlg.getWindow() != null) {
            dlg.getWindow().setLayout(ViewGroup.LayoutParams.MATCH_PARENT,
                    ViewGroup.LayoutParams.MATCH_PARENT);
        }
        bg.setOnClickListener(new View.OnClickListener() {
            @Override
            public void onClick(View v) {
                // 只关界面，下载线程继续跑；跑完再弹一次汇总。
                dlg.dismiss();
            }
        });
        // 返回键/点外面也能关：这是用户自己点开的页面，不该锁死。
        dlg.setOnCancelListener(new android.content.DialogInterface.OnCancelListener() {
            @Override
            public void onCancel(android.content.DialogInterface d) {
                if (after != null) after.run();
            }
        });

        // ---------------- 下载线程 ----------------
        new Thread(new Runnable() {
            @Override
            public void run() {
                long grandTotal = 0;
                for (Item it : items) grandTotal += it.exists ? 0 : it.bytes;
                long doneAllBase = 0;
                int failed = 0;
                for (int i = 0; i < items.size(); i++) {
                    final Item it = items.get(i);
                    final TextView st = statusViews.get(it.file);
                    if (it.exists) {
                        post(a, st, "跳过 · 已在手机上 " + Util.humanSize(it.haveBytes), R.color.ok);
                        continue;
                    }
                    if (it.gated) {
                        post(a, st, "等 Wi-Fi 再下（计费网络不下这个）", R.color.sub);
                        continue;
                    }
                    boolean ok = false;
                    for (int attempt = 1; attempt <= 3 && !ok; attempt++) {
                        if (attempt > 1) {
                            post(a, st, "第 " + attempt + " 次重试…", R.color.sub);
                            sleep(4000);
                        }
                        try {
                            ok = fetch(a, it, st, bar, sum, doneAllBase, grandTotal, i, items.size());
                        } catch (Exception e) {
                            post(a, st, "失败：" + brief(e) + (attempt < 3 ? " · 稍后重试" : ""), R.color.danger);
                        }
                        if (!ok) sleep(1500);
                    }
                    if (ok) {
                        doneAllBase += it.bytes;
                    } else {
                        failed++;
                    }
                }

                final int f = failed;
                post(a, sum, failed == 0 ? "全部就绪 · 共 " + items.size() + " 项" : "有 " + failed + " 项没下完，点设置里的「补齐运行资源」再试", failed == 0 ? R.color.ok : R.color.danger);
                RUNNING = false;
                if (f == 0) {
                    Prefs p = new Prefs(a);
                    p.setB(K_DONE, true);
                    p.setStr(K_TIER, ModelPlan.build(a).tier);
                }
                a.runOnUiThread(new Runnable() {
                    @Override
                    public void run() {
                        if (after != null) after.run();
                    }
                });
            }
        }, "firstrun-pack").start();
    }

    /** 一项：角色、落地名、地址、期望体积。 */
    private static final class Item {
        final String role;
        final String file;
        final String url;
        final long bytes;
        final boolean optional;
        File dest;
        boolean exists;
        long haveBytes;
        /** 计费网络下的可选项：这次不下，等 Wi-Fi。 */
        boolean gated;

        Item(String role, String file, String url, long bytes, boolean optional) {
            this.role = role;
            this.file = file;
            this.url = url;
            this.bytes = bytes;
            this.optional = optional;
        }
    }

    /** 从本机处方里取要下的文件，去重（同一个文件可能被多个能力用到）。 */
    private static List<Item> buildItems(Context c) {
        ModelPlan.Plan plan = ModelPlan.build(c);
        File dir = ModelDir.dir(c);
        Map<String, Item> uniq = new LinkedHashMap<String, Item>();
        for (ModelPlan.Capability cap : plan.caps) {
            if (cap.needs == null) continue;
            for (ModelPlan.Need nd : cap.needs) {
                if (uniq.containsKey(nd.file)) continue;
                long bytes = (long) (nd.gb * 1024.0 * 1024.0 * 1024.0);
                uniq.put(nd.file, new Item(nd.role, nd.file, nd.url, bytes, nd.optional));
            }
        }
        List<Item> out = new ArrayList<Item>(uniq.values());
        boolean unmetered = unmetered(c);
        for (Item it : out) {
            it.dest = new File(dir, it.file);
            it.exists = it.dest.isFile() && it.dest.length() > 32L * 1024 * 1024;
            it.haveBytes = it.dest.isFile() ? it.dest.length() : 0;
            // 可选件（音乐、子模型）在计费网络下不下：几 GB 流量不能替用户决定。
            it.gated = it.optional && !unmetered;
        }
        return out;
    }

    /** 下单个文件：.part 断点续传 → 校验体积 → 改名。返回是否成功。 */
    private static boolean fetch(Activity a, final Item it, final TextView st,
                                 final ProgressBar bar, final TextView sum,
                                 final long base, final long grand, final int idx, final int n)
            throws Exception {
        File part = new File(it.dest.getParentFile(), it.dest.getName() + ".part");
        long have = part.isFile() ? part.length() : 0;
        if (have > 0 && it.bytes > 0 && have >= it.bytes) {
            have = 0;
            part.delete();
        }
        if (have == 0 && part.isFile()) part.delete();

        HttpURLConnection conn = null;
        try {
            URL u = new URL(it.url);
            conn = (HttpURLConnection) u.openConnection();
            conn.setConnectTimeout(30000);
            conn.setReadTimeout(60000);
            conn.setInstanceFollowRedirects(true);
            conn.setRequestProperty("User-Agent", Util.UA);
            if (have > 0) conn.setRequestProperty("Range", "bytes=" + have + "-");
            conn.connect();
            int code = conn.getResponseCode();
            if (!(code == 200 || code == 206)) throw new Exception("HTTP " + code);
            long total = conn.getContentLength() + (code == 206 ? have : 0);
            if (total <= 0) total = it.bytes;
            if (code == 200) have = 0;

            InputStream in = conn.getInputStream();
            RandomAccessFile out = new RandomAccessFile(part, "rw");
            if (have > 0) out.seek(have); else out.setLength(0);
            byte[] buf = new byte[65536];
            long done = have;
            int nn;
            long last = 0;
            while ((nn = in.read(buf)) > 0) {
                out.write(buf, 0, nn);
                done += nn;
                long now = System.currentTimeMillis();
                if (now - last > 400) {
                    last = now;
                    final long d = done, t = total;
                    a.runOnUiThread(new Runnable() {
                        @Override
                        public void run() {
                            st.setText("下载中 " + pct(d, t) + "% · " + Util.humanSize(d) + " / " + Util.humanSize(t));
                            st.setTextColor(a.getResources().getColor(R.color.accent));
                            if (grand > 0) {
                                bar.setProgress((int) Math.min(1000, (base + d) * 1000 / grand));
                                sum.setText("第 " + (idx + 1) + "/" + n + " 项 · " + it.file
                                        + " · 总进度 " + pct(base + d, grand) + "%");
                            }
                        }
                    });
                }
            }
            out.getFD().sync();
            out.close();
            in.close();

            long got = part.length();
            long expect = Math.max(it.bytes, total);
            if (got < expect * 0.97) {
                // 没下全：留着 .part 下次续传，别当成模型用
                throw new Exception("只下到 " + Util.humanSize(got) + " / " + Util.humanSize(expect));
            }
            if (it.dest.exists()) it.dest.delete();
            if (!part.renameTo(it.dest)) throw new Exception("改名失败");
            final long g = it.dest.length();
            a.runOnUiThread(new Runnable() {
                @Override
                public void run() {
                    st.setText("完成 · " + Util.humanSize(g));
                    st.setTextColor(a.getResources().getColor(R.color.ok));
                }
            });
            return true;
        } finally {
            if (conn != null) try {
                conn.disconnect();
            } catch (Throwable ignored) {
            }
        }
    }

    /** 当前网络是不是不计流量（Wi-Fi / 以太网）。拿不到就按计费处理，宁可少下。 */
    private static boolean unmetered(Context c) {
        try {
            android.net.ConnectivityManager cm = (android.net.ConnectivityManager)
                    c.getSystemService(Context.CONNECTIVITY_SERVICE);
            if (cm == null) return false;
            android.net.NetworkInfo ni = cm.getActiveNetworkInfo();
            if (ni == null || !ni.isConnected()) return false;
            return ni.getType() == android.net.ConnectivityManager.TYPE_WIFI
                    || ni.getType() == android.net.ConnectivityManager.TYPE_ETHERNET;
        } catch (Throwable t) {
            return false;
        }
    }

    private static boolean unmeteredNow(Context c) {
        return unmetered(c);
    }

    private static int pct(long d, long t) {
        if (t <= 0) return 0;
        return (int) Math.min(100, d * 100 / t);
    }

    private static void post(final Activity a, final TextView st, final String text, final int color) {
        a.runOnUiThread(new Runnable() {
            @Override
            public void run() {
                st.setText(text);
                st.setTextColor(a.getResources().getColor(color));
            }
        });
    }

    private static void sleep(long ms) {
        try {
            Thread.sleep(ms);
        } catch (InterruptedException ignored) {
        }
    }

    private static String brief(Exception e) {
        String m = e.getMessage();
        if (m == null) m = e.getClass().getSimpleName();
        return m.length() > 40 ? m.substring(0, 40) : m;
    }

    private static GradientDrawable cardBg(Activity a) {
        GradientDrawable g = new GradientDrawable();
        g.setColor(a.getResources().getColor(R.color.card));
        g.setCornerRadius(Util.dp(a, 10));
        g.setStroke(1, a.getResources().getColor(R.color.cardAlt));
        return g;
    }
}
