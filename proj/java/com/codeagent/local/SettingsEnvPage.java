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

    // 这几项以前写死在代码里（扫描 500 条、目录 8 层、底座 6G…），现在摆到界面上由用户自己定
    private EditText fsCapEt;
    private EditText statDepthEt;
    private EditText kbDepthEt;
    private EditText rootfsMbEt;
    private EditText rootfsFilesEt;
    private EditText reuseEt;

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
        body.addView(ui.groupLabel("性能与上限（按需自己设）"));
        body.addView(ui.hint("这些以前是写死在代码里的天花板。填 0 就是「不限制 / 按本机自动」，"
                + "填了数字就完全按你填的跑——机器越好，越该把这些调大。"));
        fsCapEt = ui.fieldGroup(body, "文件扫描条数上限（0 = 不限）",
                String.valueOf(prefs.i(Prefs.K_FS_SCAN_CAP, 0)), android.text.InputType.TYPE_CLASS_NUMBER);
        statDepthEt = ui.fieldGroup(body, "目录统计递归层数（默认 8）",
                String.valueOf(prefs.i(Prefs.K_STAT_DEPTH, 8)), android.text.InputType.TYPE_CLASS_NUMBER);
        kbDepthEt = ui.fieldGroup(body, "知识库索引递归层数（默认 8）",
                String.valueOf(prefs.i(Prefs.K_KB_DEPTH, 0)), android.text.InputType.TYPE_CLASS_NUMBER);
        rootfsMbEt = ui.fieldGroup(body, "沙箱底座解压上限（MB，默认 6144）",
                String.valueOf(prefs.i(Prefs.K_ROOTFS_TOTAL_MB, 6144)), android.text.InputType.TYPE_CLASS_NUMBER);
        rootfsFilesEt = ui.fieldGroup(body, "沙箱解压文件数上限（0 = 不限）",
                String.valueOf(prefs.i(Prefs.K_ROOTFS_FILES_MAX, 0)), android.text.InputType.TYPE_CLASS_NUMBER);
        reuseEt = ui.fieldGroup(body, "同一问题研究材料复用时长（分钟，0 = 用联网页里的设置）",
                String.valueOf(prefs.i(Prefs.K_AGENT_REUSE_MIN, 0)), android.text.InputType.TYPE_CLASS_NUMBER);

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
                installEnv(envView, "nodejs", "node");
            }
        }));
        envRow.addView(ui.button("装 gcc", new OnClickListener() {
            @Override
            public void onClick(View v) {
                installEnv(envView, "gcc musl-dev", "gcc");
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
                prefs.setStr(Prefs.K_SB_ROOT, "ubuntu");
                baseView.setText(baseLine() + "\n已切到完整底座。下一次执行代码、装包都走它。");
            }
        }));
        body.addView(baseRow1);

        LinearLayout baseRow2 = new LinearLayout(ctx);
        baseRow2.setOrientation(LinearLayout.HORIZONTAL);
        baseRow2.addView(ui.button("↩ 切回精简版", new OnClickListener() {
            @Override
            public void onClick(View v) {
                prefs.setStr(Prefs.K_SB_ROOT, "alpine");
                baseView.setText(baseLine() + "\n已切回精简版。完整底座的文件还留着，随时可以再切回去。");
            }
        }));
        baseRow2.addView(ui.button("🗑 删除完整底座", new OnClickListener() {
            @Override
            public void onClick(View v) {
                prefs.setStr(Prefs.K_SB_ROOT, "alpine");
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
                et.setText(prefs.str(Prefs.K_SB_BASE_URL, BaseRoot.defaultUrl()));
                new AlertDialog.Builder(ctx)
                        .setTitle("完整底座下载地址")
                        .setView(et)
                        .setPositiveButton("保存", new android.content.DialogInterface.OnClickListener() {
                            @Override
                            public void onClick(android.content.DialogInterface d, int w) {
                                String u = et.getText().toString().trim();
                                prefs.setStr(Prefs.K_SB_BASE_URL, u.length() == 0 ? BaseRoot.defaultUrl() : u);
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
        final TextView store = ui.hint("统计中…");
        body.addView(store);
        // 这个统计要递归几十 GB 的模型和工作区。放在主线程建界面的路径上，
        // 模型一多就会白屏半天。改到后台算完再回填。
        new Thread(new Runnable() {
            @Override
            public void run() {
                final String txt = SettingsCleanPage.storeLine(ctx);
                store.post(new Runnable() {
                    @Override
                    public void run() {
                        store.setText(txt);
                    }
                });
            }
        }).start();
        return body;
    }

    /** 保存这一页的上限设置：没建过控件时一律沿用已存值，不能拿默认值把用户调好的覆盖掉。 */
    void apply() {
        if (fsCapEt != null) {
            prefs.setI(Prefs.K_FS_SCAN_CAP, SettingRule.in(fsCapEt.getText().toString(),
                    prefs.i(Prefs.K_FS_SCAN_CAP, 0), 0, Integer.MAX_VALUE));
        }
        if (statDepthEt != null) {
            prefs.setI(Prefs.K_STAT_DEPTH, SettingRule.in(statDepthEt.getText().toString(),
                    prefs.i(Prefs.K_STAT_DEPTH, 8), 1, 64));
        }
        if (kbDepthEt != null) {
            prefs.setI(Prefs.K_KB_DEPTH, SettingRule.in(kbDepthEt.getText().toString(),
                    prefs.i(Prefs.K_KB_DEPTH, 0), 0, 64));
        }
        if (rootfsMbEt != null) {
            prefs.setI(Prefs.K_ROOTFS_TOTAL_MB, SettingRule.in(rootfsMbEt.getText().toString(),
                    prefs.i(Prefs.K_ROOTFS_TOTAL_MB, 6144), 512, 65536));
        }
        if (rootfsFilesEt != null) {
            prefs.setI(Prefs.K_ROOTFS_FILES_MAX, SettingRule.in(rootfsFilesEt.getText().toString(),
                    prefs.i(Prefs.K_ROOTFS_FILES_MAX, 0), 0, Integer.MAX_VALUE));
        }
        if (reuseEt != null) {
            prefs.setI(Prefs.K_AGENT_REUSE_MIN, SettingRule.in(reuseEt.getText().toString(),
                    prefs.i(Prefs.K_AGENT_REUSE_MIN, 0), 0, 10080));
        }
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
                    // 默认必须按本机 ABI 选（BaseRoot.defaultUrl），不能回落到写死的 arm64 地址：
                    // 2027-01-01 实测，x86_64 模拟器上就是这么下到了 arm64 的底座，
                    // 解压后 sh 的 ELF machine 是 0xb7，proot 一启动就 signal 4（退 132）。
                    }, BaseRoot.harmonize(prefs.str(Prefs.K_SB_BASE_URL, BaseRoot.defaultUrl())));
                    post(new Runnable() {
                        public void run() {
                            // 已经生效了就别再让用户去点「切到完整底座」（实测踩过：状态行写着
                            // 「当前生效：完整底座（Ubuntu）」，尾巴却提示「点上面的切到完整底座」）。
                            boolean live = "ubuntu".equals(new Sandbox(ctx).activeBase());
                            out.setText(baseLine() + (live
                                    ? "\n装好了，现在就在用它。下面点「🔍 实测当前底座能不能装东西」可以确认 apt 真能用。"
                                    : "\n装好了。要用它，点上面的「⚡ 切到完整底座」。"));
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
                        String rr = (x == null ? "无输出" : x[0]) + "\n退出码 " + (x == null ? "-" : x[1]);
                        // proot 跑不动时它只会甩一句英文（实测：proot info: vpid 1: terminated with
                        // signal 4 / 退出码 132）。这里给出中文原因和下一步，别让用户对着英文猜。
                        if (rr.contains("signal 4") || rr.contains("退出码 132")) {
                            rr = rr + "\n\n这多半是「底座架构和手机 CPU 不匹配」：底座里的程序一启动就被判非法指令。"
                                    + "本机需要的架构是 " + (BaseRoot.defaultUrl().contains("amd64") ? "amd64（x86_64）" : "arm64（aarch64）")
                                    + "。可以到上面「换下载地址」核一下链接里的架构，或者点「删除完整底座」后用默认地址重下一次。";
                        } else if (rr.contains("signal 11") || rr.contains("退出码 139")) {
                            rr = rr + "\n\n这是底座里的程序一启动就崩溃（段错误），常见于 rootfs 解压不完整。"
                                    + "点「删除完整底座」后按默认地址重下一次最省事。";
                        }
                        r = rr;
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

    private void installEnv(final TextView view, final String pkgs, final String probe) {
        view.setText("正在安装 " + pkgs + " …（首次几十秒，走国内镜像）");
        new Thread(new Runnable() {
            public void run() {
                final String line;
                String tmp;
                try {
                    Sandbox sb = new Sandbox(ctx);
                    // 装完要验证的命令名和包名常常不一样：nodejs 包装完叫 node。
                    // 以前只传包名去 command -v（nodejs），必然找不到，于是被判半装、卸载重装再来一遍，最后报失败。
                    boolean ok = sb.install(pkgs, probe);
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
