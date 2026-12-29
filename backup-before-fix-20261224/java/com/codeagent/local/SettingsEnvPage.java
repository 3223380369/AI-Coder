package com.codeagent.local;

import android.app.AlertDialog;
import android.content.Context;
import android.view.View;
import android.view.View.OnClickListener;
import android.widget.CheckBox;
import android.widget.EditText;
import android.widget.LinearLayout;
import android.widget.TextView;
import android.widget.Toast;

/**
 * 设置里的「运行环境」整页：沙箱里有什么工具、缺什么怎么装、要不要换完整底座、网络通不通。
 *
 * <p>这一页原来一百四十多行，还带着四个私有助手（底座说明、安装底座、探测底座、装工具），
 * 加起来近两百五十行，全挤在设置页里。它不读任何输入框、不进保存流程，
 * 只依赖设置对象存几个键，所以搬出来最干净。
 */
final class SettingsEnvPage {

    private final Context ctx;
    private final UiKit ui;
    private final Prefs prefs;

    SettingsEnvPage(Context ctx, UiKit ui, Prefs prefs) {
        this.ctx = ctx;
        this.ui = ui;
        this.prefs = prefs;
    }

    private void post(Runnable r) {
        new android.os.Handler(android.os.Looper.getMainLooper()).post(r);
    }

    private void confirm(String title, String msg, String positive, final Runnable ok) {
        new android.app.AlertDialog.Builder(ctx)
                .setTitle(title)
                .setMessage(msg)
                .setPositiveButton(positive, new android.content.DialogInterface.OnClickListener() {
                    public void onClick(android.content.DialogInterface d, int w) {
                        ok.run();
                    }
                })
                .setNegativeButton("取消", null)
                .show();
    }

    private void confirm(String title, String msg, final Runnable ok) {
        confirm(title, msg, "确定", ok);
    }
    LinearLayout build() {
        LinearLayout body = ui.newBody();
        body.addView(ui.groupLabel("内置 Linux 沙箱"));
        final TextView envView = ui.hint("python3 自带；node / gcc 缺的时候第一次运行对应代码会自动装。"
                + "也可以点下面的按钮手动检测与安装（走 Alpine 镜像，需联网）。");
        body.addView(envView);
        LinearLayout envRow = new LinearLayout(ctx);
        envRow.setOrientation(LinearLayout.HORIZONTAL);
        envRow.addView(ui.button("检测环境", new OnClickListener() {
            @Override
            public void onClick(View v) {
                envView.setText("检测中…");
                new Thread(new Runnable() {
                    public void run() {
                        final String line;
                        String tmp;
                        try {
                            Sandbox sb = new Sandbox(ctx);
                            tmp = sb.capabilityLine();
                        } catch (Throwable t) {
                            tmp = "检测失败：" + t;
                        }
                        line = tmp;
                        post(new Runnable() {
                            public void run() {
                                envView.setText(line);
                            }
                        });
                    }
                }, "env-check").start();
            }
        }));
        envRow.addView(ui.button("装 Node", new OnClickListener() {
            @Override
            public void onClick(View v) {
                installEnv(envView, "nodejs");
            }
        }));
        envRow.addView(ui.button("装 gcc", new OnClickListener() {
            @Override
            public void onClick(View v) {
                installEnv(envView, "gcc musl-dev");
            }
        }));
        body.addView(envRow);

        // ---------------- 完整发行底座（可选加装） ----------------
        body.addView(ui.groupLabel("完整发行底座（可选）"));
        final TextView baseView = ui.hint(baseLine());
        body.addView(baseView);
        body.addView(ui.hint("精简底座随安装包自带，一直在。这里是另一套完整发行版：apt 里软件全，"
                + "很多按常规发行版编译的程序能直接跑。两套各占各的目录，装它、删它都不动精简底座。"
                + "首次要联网下 30 兆左右，支持断点续传；装好后可以随时切回来。"));

        LinearLayout baseRow1 = new LinearLayout(ctx);
        baseRow1.setOrientation(LinearLayout.HORIZONTAL);
        baseRow1.addView(ui.button("⬇ 下载并安装", new OnClickListener() {
            @Override
            public void onClick(View v) {
                installBase(baseView);
            }
        }));
        baseRow1.addView(ui.button("⚡ 切到完整底座", new OnClickListener() {
            @Override
            public void onClick(View v) {
                if (!BaseRoot.installed(ctx)) {
                    baseView.setText("还没装完整底座，先点「下载并安装」。");
                    return;
                }
                prefs.setStr("sb_root", "ubuntu");
                baseView.setText(baseLine() + "\n已切到完整底座。下一次执行代码、装包都走它。");
            }
        }));
        body.addView(baseRow1);

        LinearLayout baseRow2 = new LinearLayout(ctx);
        baseRow2.setOrientation(LinearLayout.HORIZONTAL);
        baseRow2.addView(ui.button("↩ 切回精简版", new OnClickListener() {
            @Override
            public void onClick(View v) {
                prefs.setStr("sb_root", "alpine");
                baseView.setText(baseLine() + "\n已切回精简版。完整底座的文件还留着，随时可以再切回去。");
            }
        }));
        baseRow2.addView(ui.button("🗑 删除完整底座", new OnClickListener() {
            @Override
            public void onClick(View v) {
                prefs.setStr("sb_root", "alpine");
                BaseRoot.remove(ctx);
                baseView.setText(baseLine() + "\n已删除完整底座，并切回精简版。");
            }
        }));
        body.addView(baseRow2);
        body.addView(ui.button("⚙ 换下载地址（可填镜像）", new OnClickListener() {
            @Override
            public void onClick(View v) {
                final EditText et = new EditText(ctx);
                et.setHint("https://…/ubuntu-base-…-arm64.tar.gz");
                et.setTextColor(ctx.getResources().getColor(R.color.text));
                et.setHintTextColor(ctx.getResources().getColor(R.color.sub));
                et.setSingleLine(true);
                et.setText(prefs.str("sb_base_url", BaseRoot.URL_DEFAULT));
                new AlertDialog.Builder(ctx)
                        .setTitle("完整底座下载地址")
                        .setView(et)
                        .setPositiveButton("保存", new android.content.DialogInterface.OnClickListener() {
                            @Override
                            public void onClick(android.content.DialogInterface d, int w) {
                                String u = et.getText().toString().trim();
                                prefs.setStr("sb_base_url", u.length() == 0 ? BaseRoot.URL_DEFAULT : u);
                                baseView.setText(baseLine() + "\n地址已保存。");
                            }
                        })
                        .setNegativeButton("取消", null)
                        .show();
            }
        }));
        body.addView(ui.button("🔍 实测当前底座能不能装东西", new OnClickListener() {
            @Override
            public void onClick(View v) {
                probeBase(baseView);
            }
        }));

        body.addView(ui.groupLabel("网络诊断"));
        LinearLayout netRow = new LinearLayout(ctx);
        netRow.setOrientation(LinearLayout.HORIZONTAL);
        netRow.addView(ui.button("测本机网络（约 20 秒）", new OnClickListener() {
            @Override
            public void onClick(View v) {
                envView.setText("正在检测网络（约 20 秒）…");
                new Thread(new Runnable() {
                    public void run() {
                        final String out;
                        try {
                            out = NetDiag.run();
                        } catch (Throwable t) {
                            final String bad = "诊断失败：" + t;
                            post(new Runnable() {
                                public void run() {
                                    envView.setText(bad);
                                }
                            });
                            return;
                        }
                        post(new Runnable() {
                            public void run() {
                                envView.setText(Util.truncate(out, 900));
                            }
                        });
                    }
                }, "net-diag").start();
            }
        }));
        body.addView(netRow);
        body.addView(ui.hint("手机上「抓页失败」常常不是 App 的错：预测 DNS 会把域名指到 198.18.x.x 假地址。"
                + "这里在 App 进程内逐个实测站点，失败时会写明是哪一层断了。"));

        body.addView(ui.groupLabel("存储占用"));
        TextView store = ui.hint("统计中…");
        body.addView(store);
        store.setText(SettingsCleanPage.storeLine(ctx));
        return body;
    }

    private String baseLine() {
        String now = "ubuntu".equals(new Sandbox(ctx).activeBase())
                ? "完整底座（Ubuntu）" : "精简版（Alpine）";
        return "完整底座：" + BaseRoot.state(ctx) + "\n当前生效：" + now;
    }

    /** 下载并安装完整底座：后台跑，进度直接刷在这行字上。 */
    private void installBase(final TextView out) {
        out.setText("开始下载…");
        new Thread(new Runnable() {
            public void run() {
                try {
                    BaseRoot.install(ctx, new BaseRoot.Progress() {
                        public void on(final String stage, final long done, final long total) {
                            post(new Runnable() {
                                public void run() {
                                    StringBuilder s = new StringBuilder(stage);
                                    if (done >= 0) {
                                        s.append(' ').append(BaseRoot.mb(done));
                                        if (total > 0) {
                                            s.append(" / ").append(BaseRoot.mb(total))
                                                    .append("（").append(done * 100 / total).append("%）");
                                        }
                                    }
                                    out.setText(s.toString());
                                }
                            });
                        }
                    }, prefs.str("sb_base_url", BaseRoot.URL_DEFAULT));
                    post(new Runnable() {
                        public void run() {
                            out.setText(baseLine() + "\n装好了。要用它，点上面的「切到完整底座」。");
                        }
                    });
                } catch (final Throwable t) {
                    post(new Runnable() {
                        public void run() {
                            out.setText("安装失败：" + (t.getMessage() == null ? t.toString() : t.getMessage())
                                    + "\n再点一次会从断点继续。");
                        }
                    });
                }
            }
        }, "base-install").start();
    }

    /** 真跑一条命令验证当前底座：能不能装包、能不能联网。 */
    private void probeBase(final TextView out) {
        out.setText("正在实测当前底座…");
        new Thread(new Runnable() {
            public void run() {
                final String r;
                try {
                    Sandbox sb = new Sandbox(ctx);
                    if (!sb.ensure()) {
                        r = "底座没起来：" + sb.state();
                    } else {
                        String[] x = sb.exec("cat /etc/os-release 2>/dev/null | head -3; echo '---'; "
                                + "command -v apt-get >/dev/null && echo 'apt 可用' || echo '没有 apt'; "
                                + "command -v apk >/dev/null && echo 'apk 可用' || echo '没有 apk'; "
                                + "echo '---'; "
                                + "if command -v curl >/dev/null; then curl -s -m 10 -o /dev/null -w '%{http_code}' http://ports.ubuntu.com/; "
                                + "else echo '没装 curl'; fi", 60000);
                        r = (x == null ? "无输出" : x[0]) + "\n退出码 " + (x == null ? "-" : x[1]);
                    }
                } catch (Throwable t) {
                    post(new Runnable() {
                        public void run() {
                            out.setText("实测出错：" + t);
                        }
                    });
                    return;
                }
                post(new Runnable() {
                    public void run() {
                        out.setText(Util.truncate(r, 900));
                    }
                });
            }
        }, "base-probe").start();
    }

    private void installEnv(final TextView view, final String pkgs) {
        view.setText("正在安装 " + pkgs + " …（首次几十秒，走国内镜像）");
        new Thread(new Runnable() {
            public void run() {
                final String line;
                String tmp;
                try {
                    Sandbox sb = new Sandbox(ctx);
                    boolean ok = sb.install(pkgs);
                    tmp = (ok ? "✅ 已安装 " + pkgs + "。当前：" : "❌ 安装失败（检查网络后重试）。当前：")
                            + sb.capabilityLine();
                } catch (Throwable t) {
                    tmp = "安装异常：" + t;
                }
                line = tmp;
                post(new Runnable() {
                    public void run() {
                        view.setText(line);
                        Toast.makeText(ctx, line.startsWith("✅") ? "安装完成" : "安装失败",
                                Toast.LENGTH_SHORT).show();
                    }
                });
            }
        }, "env-install").start();
    }
}
