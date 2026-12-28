package com.codeagent.local;

import android.content.Context;
import android.graphics.Typeface;
import android.graphics.drawable.GradientDrawable;
import android.view.Gravity;
import android.view.View;
import android.view.View.OnClickListener;
import android.widget.LinearLayout;
import android.widget.TextView;
import android.widget.Toast;

import java.io.File;

/**
 * 设置里的「数据与清理」整页：一键清空、分项清理、会话回收站、当前用量。
 *
 * <p>原来挤在设置页里一百七十多行。这些动作全是「删东西」，风险最高的地方，
 * 单独成一页反而更容易逐条核对：删什么、留什么、删完刷哪个视图。
 * 它不碰任何设置项，所以不需要反向读设置页。
 */
final class SettingsCleanPage {

    interface Host {
        void factoryReset();

        void clearChatHistory();

        void clearLogs();

        void clearWorkspace();

        String dataSummary();

        /** 回收站里恢复出一条会话后，让主界面把内存里的会话号切到这一条。 */
        void onSessionRestored(String id);

        void rebuildInfo();

        void refreshHub();
    }

    private final Context ctx;
    private final UiKit ui;
    private final Host host;

    SettingsCleanPage(Context ctx, UiKit ui, Host host) {
        this.ctx = ctx;
        this.ui = ui;
        this.host = host;
    }

    private void confirm(String title, String msg, final Runnable ok) {
        confirm(title, msg, "确认清空", ok);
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
    LinearLayout build() {
        LinearLayout body = ui.newBody();

        // 一键清空：最显眼的那个
        TextView wipe = new TextView(ctx);
        wipe.setText("🧹 一键清空历史信息");
        wipe.setTextSize(16f);
        wipe.setTypeface(Typeface.DEFAULT_BOLD);
        wipe.setGravity(Gravity.CENTER);
        wipe.setTextColor(0xFFFFFFFF);
        wipe.setPadding(0, Util.dp(ctx, 18), 0, Util.dp(ctx, 18));
        GradientDrawable wg = new GradientDrawable(GradientDrawable.Orientation.TL_BR,
                new int[]{0xFFF85149, 0xFFB3302A});
        wg.setCornerRadius(Util.dp(ctx, 22));
        wipe.setBackground(wg);
        LinearLayout.LayoutParams wlp = new LinearLayout.LayoutParams(
                LinearLayout.LayoutParams.MATCH_PARENT, LinearLayout.LayoutParams.WRAP_CONTENT);
        wlp.topMargin = Util.dp(ctx, 8);
        wlp.bottomMargin = Util.dp(ctx, 6);
        body.addView(wipe, wlp);
        wipe.setOnClickListener(new OnClickListener() {
            @Override
            public void onClick(View v) {
                confirm("清空全部历史信息？",
                        "会被删除：全部对话会话与回收站副本、各类日志、研究证据、工作区里的代码文件、\n"
                                + "通知摘要、三层记忆（长期 / 短期）、知识库索引。\n"
                                + "会保留：模型文件（gguf / whisper / 投影器）和所有设置项。此操作不可撤销。",
                        new Runnable() {
                            public void run() {
                                host.factoryReset();
                                host.rebuildInfo();
                                host.refreshHub();
                                Toast.makeText(ctx, "已清空：对话 / 日志 / 工作区", Toast.LENGTH_LONG).show();
                            }
                        });
            }
        });
        body.addView(ui.hint("如果你只想清一样，用下面的分项按钮；「一键」会把这三类一起清掉。"));

        body.addView(ui.groupLabel("分项清理"));
        LinearLayout row1 = new LinearLayout(ctx);
        row1.setOrientation(LinearLayout.HORIZONTAL);
        row1.addView(ui.button("只清对话历史", new OnClickListener() {
            @Override
            public void onClick(View v) {
                confirm("清空对话历史？", "界面消息和 chat.json 会一起清掉，模型与设置不动。", new Runnable() {
                    public void run() {
                        host.clearChatHistory();
                        host.refreshHub();
                    }
                });
            }
        }));
        row1.addView(ui.button("只清日志", new OnClickListener() {
            @Override
            public void onClick(View v) {
                confirm("清空全部日志？", "研究/检索/音频/崩溃日志都会删除。", new Runnable() {
                    public void run() {
                        host.clearLogs();
                        host.rebuildInfo();
                    }
                });
            }
        }));
        body.addView(row1);
        LinearLayout row2 = new LinearLayout(ctx);
        row2.setOrientation(LinearLayout.HORIZONTAL);
        row2.addView(ui.button("只清工作区文件", new OnClickListener() {
            @Override
            public void onClick(View v) {
                confirm("清空工作区？", "workspace 里你写过的代码文件会被删除（README 会自动重建）。",
                        new Runnable() {
                            public void run() {
                                host.clearWorkspace();
                                host.rebuildInfo();
                            }
                        });
            }
        }));
        body.addView(row2);

        body.addView(ui.groupLabel("会话回收站"));
        final LinearLayout trashBox = new LinearLayout(ctx);
        trashBox.setOrientation(LinearLayout.VERTICAL);
        body.addView(trashBox);
        fillTrashBox(trashBox);

        body.addView(ui.groupLabel("当前用量"));
        body.addView(ui.hint(host == null ? "" : host.dataSummary() + "\n" + storeLine(ctx)));

        body.addView(ui.groupLabel("说明"));
        body.addView(ui.hint("清空不会动模型：gguf、whisper、投影器都在模型目录里（「模型文件管理」顶部写着具体路径），"
                + "后续研究想复用旧证据，请在清空前先到「日志与自检」里复制需要的片段。"));
        return body;
    }

    /** 会话回收站：删除会话时自动留副本，这里可恢复或彻底删除。 */
    private void fillTrashBox(final LinearLayout box) {
        box.removeAllViews();
        final SessionStore store = new SessionStore(ctx);
        java.util.List<SessionStore.TrashItem> items = store.trashItems();
        if (items.isEmpty()) {
            box.addView(ui.hint("回收站是空的。删除会话时会自动留一份副本（最多 20 条）。"));
            return;
        }
        java.text.SimpleDateFormat fmt =
                new java.text.SimpleDateFormat("MM-dd HH:mm", java.util.Locale.CHINA);
        for (final SessionStore.TrashItem it : items) {
            LinearLayout card = new LinearLayout(ctx);
            card.setOrientation(LinearLayout.VERTICAL);
            card.setPadding(Util.dp(ctx, 14), Util.dp(ctx, 12),
                    Util.dp(ctx, 14), Util.dp(ctx, 10));
            card.setBackground(ui.roundFill(ctx.getResources().getColor(R.color.card), 18, false));
            LinearLayout.LayoutParams clp = new LinearLayout.LayoutParams(
                    LinearLayout.LayoutParams.MATCH_PARENT, LinearLayout.LayoutParams.WRAP_CONTENT);
            clp.topMargin = Util.dp(ctx, 6);
            card.setLayoutParams(clp);

            TextView title = new TextView(ctx);
            title.setText(it.title);
            title.setTextSize(13.5f);
            title.setTypeface(Typeface.DEFAULT_BOLD);
            title.setTextColor(ctx.getResources().getColor(R.color.text));
            card.addView(title);

            TextView meta = new TextView(ctx);
            meta.setText(it.count + " 条 · 删除于 " + fmt.format(new java.util.Date(it.ts)));
            meta.setTextSize(11.5f);
            meta.setTextColor(ctx.getResources().getColor(R.color.sub));
            meta.setPadding(0, Util.dp(ctx, 3), 0, Util.dp(ctx, 7));
            card.addView(meta);

            LinearLayout acts = new LinearLayout(ctx);
            acts.setOrientation(LinearLayout.HORIZONTAL);
            acts.addView(ui.button("恢复", new OnClickListener() {
                @Override
                public void onClick(View v) {
                    String id = store.restoreTrash(it.file);
                    if (id == null) {
                        Toast.makeText(ctx, "恢复失败：文件可能已不存在", Toast.LENGTH_SHORT).show();
                    } else {
                        // 索引里的 current 已经改成恢复出来的这条，界面必须跟着切，
                        // 否则用户在设置里恢复了会话，回到对话页看到的还是之前那条
                        host.onSessionRestored(id);
                        Toast.makeText(ctx, "已恢复并切到这条会话", Toast.LENGTH_SHORT).show();
                    }
                    fillTrashBox(box);
                }
            }));
            acts.addView(ui.button("彻底删除", new OnClickListener() {
                @Override
                public void onClick(View v) {
                    confirm("彻底删除这条会话？", "「" + it.title + "」将从回收站永久删除，不可恢复。",
                            "彻底删除", new Runnable() {
                                public void run() {
                                    store.purgeTrash(it.file);
                                    fillTrashBox(box);
                                }
                            });
                }
            }));
            card.addView(acts);
            box.addView(card);
        }
        box.addView(ui.button("清空回收站", new OnClickListener() {
            @Override
            public void onClick(View v) {
                confirm("清空回收站？", "回收站里 " + store.trashItems().size()
                        + " 条会话副本会被永久删除，不可恢复。", "清空回收站", new Runnable() {
                    public void run() {
                        int n = store.purgeAllTrash();
                        Toast.makeText(ctx, "已彻底删除 " + n + " 条", Toast.LENGTH_SHORT).show();
                        fillTrashBox(box);
                    }
                });
            }
        }));
    }

    static String storeLine(final Context ctx) {
        long models = 0;
        for (File md : ModelDir.all(ctx)) models += dirSize(md, 0);
        long ws = dirSize(new File(ctx.getFilesDir(), "workspace"), 0);
        long logs = 0;
        // 不再写死一份日志名单：files 目录下所有 .txt 都算日志。
        // 以前只数那十几个，后来新增的日志文件悄悄占着空间，清理页却看不见。
        File[] tf = ctx.getFilesDir().listFiles();
        if (tf != null) {
            for (File f : tf) {
                if (f.isFile() && f.getName().toLowerCase(java.util.Locale.US).endsWith(".txt")) {
                    logs += f.length();
                }
            }
        }
        return "模型 " + Util.humanSize(models) + " · 工作区 " + Util.humanSize(ws)
                + " · 日志 " + Util.humanSize(logs);
    }

    static long dirSize(File d) {
        return dirSize(d, 0);
    }

    static long dirSize(File d, int depth) {
        if (d == null || !d.exists()) return 0;
        // 层级过深或目录里存在指向上级的链接时，递归会绕着圈跑不完。
        if (depth > 12) return 0;
        File[] fs = d.listFiles();
        if (fs == null) return 0;
        long n = 0;
        for (File f : fs) n += f.isDirectory() ? dirSize(f, depth + 1) : f.length();
        return n;
    }
}
