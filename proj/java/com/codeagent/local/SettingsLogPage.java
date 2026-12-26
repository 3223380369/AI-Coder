package com.codeagent.local;

import android.app.AlertDialog;
import android.content.Context;
import android.content.DialogInterface;
import android.view.View;
import android.view.View.OnClickListener;
import android.widget.LinearLayout;
import android.widget.TextView;

import java.io.File;

/**
 * 设置里的「日志与自检」整页。
 *
 * <p>原来挤在两千多行的设置页里，占了两百七十来行，和「设置项怎么存」没有关系：
 * 它只做三件事——把各种日志打开看、在手机上真跑一遍本机自检、顺手报一下重复提问命中了多少次。
 * 拆出来之后，这些动作可以单独读、单独改，设置页本体也能专心管配置。
 */
final class SettingsLogPage {

    /** 页面要用的三件外部能力，由设置页提供，避免反向抱住整个设置页。 */
    interface Host {
        void showLog(String name);

        void clearLogs();

        void onLogsCleared();
    }

    private final Context ctx;
    private final UiKit ui;
    private final Host host;
    private TextView selfCheckOut;

    SettingsLogPage(Context ctx, UiKit ui, Host host) {
        this.ctx = ctx;
        this.ui = ui;
        this.host = host;
    }

    /** 破坏性操作二次确认。 */
    private void confirm(String title, String msg, final Runnable ok) {
        new AlertDialog.Builder(ctx)
                .setTitle(title)
                .setMessage(msg)
                .setPositiveButton("确认清空", new DialogInterface.OnClickListener() {
                    public void onClick(DialogInterface d, int w) {
                        ok.run();
                    }
                })
                .setNegativeButton("取消", null)
                .show();
    }
    LinearLayout build() {
        LinearLayout body = ui.newBody();
        body.addView(ui.groupLabel("研究流水线"));
        body.addView(ui.hint("计划 → 检索 → 抓正文 → 重排 → 证据包 → 回答，每一步都写了时间戳，"
                + "在手机上直接看，不用连电脑。"));
        LinearLayout logRow1 = new LinearLayout(ctx);
        logRow1.setOrientation(LinearLayout.HORIZONTAL);
        logRow1.addView(ui.button("流水线", new OnClickListener() {
            @Override
            public void onClick(View v) {
                host.showLog("debug_pipeline.txt");
            }
        }));
        logRow1.addView(ui.button("检索", new OnClickListener() {
            @Override
            public void onClick(View v) {
                host.showLog("debug_search.txt");
            }
        }));
        logRow1.addView(ui.button("证据", new OnClickListener() {
            @Override
            public void onClick(View v) {
                host.showLog("debug_evidence.txt");
            }
        }));
        body.addView(logRow1);
        LinearLayout logRow2 = new LinearLayout(ctx);
        logRow2.setOrientation(LinearLayout.HORIZONTAL);
        logRow2.addView(ui.button("音频", new OnClickListener() {
            @Override
            public void onClick(View v) {
                host.showLog("debug_audio.txt");
            }
        }));
        logRow2.addView(ui.button("崩溃记录", new OnClickListener() {
            @Override
            public void onClick(View v) {
                host.showLog("crash.txt");
            }
        }));
        logRow2.addView(ui.button("网络自检", new OnClickListener() {
            @Override
            public void onClick(View v) {
                host.showLog("netdiag.txt");
            }
        }));
        body.addView(logRow2);
        LinearLayout logRow3 = new LinearLayout(ctx);
        logRow3.setOrientation(LinearLayout.HORIZONTAL);
        logRow3.addView(ui.button("去重记录", new OnClickListener() {
            @Override
            public void onClick(View v) {
                host.showLog("debug_dedup.txt");
            }
        }));
        logRow3.addView(ui.button("API", new OnClickListener() {
            @Override
            public void onClick(View v) {
                host.showLog("debug_http.txt");
            }
        }));
        logRow3.addView(ui.button("视频", new OnClickListener() {
            @Override
            public void onClick(View v) {
                host.showLog("debug_video.txt");
            }
        }));
        body.addView(logRow3);
        LinearLayout logRow4 = new LinearLayout(ctx);
        logRow4.setOrientation(LinearLayout.HORIZONTAL);
        logRow4.addView(ui.button("研究账本", new OnClickListener() {
            @Override
            public void onClick(View v) {
                host.showLog("debug_ledger.txt");
            }
        }));
        logRow4.addView(ui.button("抓取拦截", new OnClickListener() {
            @Override
            public void onClick(View v) {
                host.showLog("debug_guard.txt");
            }
        }));
        body.addView(logRow4);
        LinearLayout logRow5 = new LinearLayout(ctx);
        logRow5.setOrientation(LinearLayout.HORIZONTAL);
        logRow5.addView(ui.button("广告规则", new OnClickListener() {
            @Override
            public void onClick(View v) {
                host.showLog("debug_adblock.txt");
            }
        }));
        logRow5.addView(ui.button("启动耗时", new OnClickListener() {
            @Override
            public void onClick(View v) {
                host.showLog("boot.txt");
            }
        }));
        body.addView(logRow5);

        body.addView(ui.groupLabel("本机自检（不需要模型）"));
        body.addView(ui.hint("点一下就在手机上真跑：账本读写/预算复位、锚定分词、DDG 解包与可达性、"
                + "五个搜索引擎 + Hacker News / Stack Overflow 真发请求、回答引用与编造数字的校验。"
                + "结果同时写进 debug_selfcheck.txt。"));
        LinearLayout row5 = new LinearLayout(ctx);
        row5.setOrientation(LinearLayout.HORIZONTAL);
        row5.addView(ui.button("账本自检", new OnClickListener() {
            @Override
            public void onClick(View v) {
                runSelfCheck(1);
            }
        }));
        row5.addView(ui.button("DDG 自检", new OnClickListener() {
            @Override
            public void onClick(View v) {
                runSelfCheck(2);
            }
        }));
        row5.addView(ui.button("锚词自检", new OnClickListener() {
            @Override
            public void onClick(View v) {
                runSelfCheck(3);
            }
        }));
        body.addView(row5);
        LinearLayout row6 = new LinearLayout(ctx);
        row6.setOrientation(LinearLayout.HORIZONTAL);
        row6.addView(ui.button("搜索自检", new OnClickListener() {
            @Override
            public void onClick(View v) {
                runSelfCheck(4);
            }
        }));
        row6.addView(ui.button("回答校验", new OnClickListener() {
            @Override
            public void onClick(View v) {
                runSelfCheck(5);
            }
        }));
        row6.addView(ui.button("全部跑一遍", new OnClickListener() {
            @Override
            public void onClick(View v) {
                runSelfCheck(0);
            }
        }));
        body.addView(row6);
        selfCheckOut = ui.hint("还没跑。");
        selfCheckOut.setTextSize(12f);
        body.addView(selfCheckOut);
        // 这行字要读整份去重日志逐行数，放主线程遇到几十 MB 的老日志会把设置页卡住。
        final TextView dedupStat = ui.hint("去重记录：统计中…");
        new Thread(new Runnable() {
            @Override
            public void run() {
                final String txt = dedupStatLine();
                dedupStat.post(new Runnable() {
                    @Override
                    public void run() {
                        dedupStat.setText(txt);
                    }
                });
            }
        }).start();
        body.addView(dedupStat);
        body.addView(ui.groupLabel("自检命令（直接发在对话里）"));
        body.addView(ui.hint("vtest 视觉链路 · atest 音频链路 · netdiag 网络 · 直接问「日志」也能看到摘要。"
                + "日志只留最近 256K，超了自动滚动清理。"));
        body.addView(ui.button("清空全部日志", new OnClickListener() {
            @Override
            public void onClick(View v) {
                confirm("清空全部日志？", "debug_*、crash、boot、netdiag 都会被删除，设置和对话不受影响。",
                        new Runnable() {
                            public void run() {
                                host.clearLogs();
                                host.onLogsCleared();
                            }
                        });
            }
        }));
        return body;
    }

    static String compact(String full) {
        StringBuilder b = new StringBuilder();
        for (String ln : full.split("\n")) {
            String s = ln.trim();
            if (s.length() == 0) continue;
            if (s.startsWith("===")) {
                if (b.length() > 0) b.append('\n');
                b.append(s.replace("=", "").trim()).append('\n');
                continue;
            }
            // 以前这里只放行 PASS 和 FAIL，WARN（引擎没结果）和 PASS github/searx 全被吞掉，
            // 结果就是界面上一片绿、实际上几个引擎一条都没拿到 —— 等于界面在骗人。
            if (s.startsWith("小计") || s.startsWith("PASS") || s.startsWith("WARN") || s.startsWith("FAIL")) {
                b.append(s).append('\n');
            }
        }
        return b.toString().trim();
    }

    private void runSelfCheck(final int mode) {
        if (selfCheckOut != null) selfCheckOut.setText("正在跑…（搜索/DDG 那几项可能要等超时）");
        final android.os.Handler h = new android.os.Handler(android.os.Looper.getMainLooper());
        new Thread(new Runnable() {
            @Override
            public void run() {
                String out;
                try {
                    switch (mode) {
                        case 1: out = SelfCheck.ledger(ctx); break;
                        case 2: out = SelfCheck.ddg(ctx); break;
                        case 3: out = SelfCheck.anchors(ctx); break;
                        case 4: out = SelfCheck.search(ctx); break;
                        case 5: out = SelfCheck.verify(ctx); break;
                        default: out = SelfCheck.all(ctx); break;
                    }
                } catch (Throwable t) {
                    out = "自检失败：" + t;
                }
                final String o = out;
                h.post(new Runnable() {
                    @Override
                    public void run() {
                        if (selfCheckOut != null) selfCheckOut.setText(o);
                    }
                });
            }
        }, "self-check").start();
    }

    /** 去重记录只数「最近 24 小时」，避免老日志把数字撑大。 */    private String dedupStatLine() {
        File f = new File(ctx.getFilesDir(), "debug_dedup.txt");
        if (!f.exists() || f.length() == 0) return "去重记录：还没有命中过重复提问。";
        java.text.SimpleDateFormat fmt = new java.text.SimpleDateFormat("MM-dd", java.util.Locale.CHINA);
        String today = fmt.format(new java.util.Date());
        String yest = fmt.format(new java.util.Date(System.currentTimeMillis() - 86400000L));
        int n = 0;
        try {
            java.io.BufferedReader r = new java.io.BufferedReader(
                    new java.io.InputStreamReader(new java.io.FileInputStream(f), "UTF-8"));
            String line;
            while ((line = r.readLine()) != null) {
                if (line.startsWith(today) || line.startsWith(yest)) n++;
            }
            r.close();
        } catch (Throwable ignored) {
        }
        return "去重记录：近 24h 命中 " + n + " 次（每次命中都会强制本轮重新核实）。";
    }
}
