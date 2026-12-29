package com.codeagent.local;

import android.app.AlertDialog;
import android.content.Context;
import android.content.DialogInterface;
import android.graphics.Typeface;
import android.view.View;
import android.view.View.OnClickListener;
import android.widget.LinearLayout;
import android.widget.TextView;
import android.widget.Toast;

import java.io.File;
import java.util.ArrayList;
import java.util.Collections;
import java.util.Comparator;
import java.util.List;
import java.util.Locale;

/**
 * 设置 · 模型管理页。
 * 上半是适配评估（模型头 + 内存预算），下半是 files/models 的文件列表，
 * 每张卡片可「设为主模型」或「删除」，删除前会把引用它的角色一并解绑。
 */
public class SettingsModelMgrPage {

    /** 只要「卸载当前模型」这一项能力，不反向依赖设置页。 */
    public interface Host {
        void unloadModel();

        /** 调起系统的文件选择器导入 gguf。 */
        void pickGgufFile();
    }

    private final Context ctx;
    private final UiKit ui;
    private final Prefs prefs;
    private final Host host;

    public SettingsModelMgrPage(Context ctx, UiKit ui, Prefs prefs, Host host) {
        this.ctx = ctx;
        this.ui = ui;
        this.prefs = prefs;
        this.host = host;
    }
    private LinearLayout modelListBox;
    private int modelListGen = 0;

    private TextView modelCheckTv;
    private volatile boolean modelCheckBusy = false;

    private void refreshModelCheck() {
        final TextView tv = modelCheckTv;
        if (tv == null) return;
        if (modelCheckBusy) return;
        modelCheckBusy = true;
        tv.setText("评估中…正在读取模型头和内存预算，稍等");
        final Prefs snapshot = prefs;
        new Thread(new Runnable() {
            @Override
            public void run() {
                String text;
                try {
                    ModelCheck.Result r = ModelCheck.assess(ctx, snapshot);
                    text = "【" + r.verdict + "】\n" + r.body + "\n建议：\n" + r.advice;
                } catch (Throwable t) {
                    text = "评估失败：" + t;
                }
                final String out = text;
                tv.post(new Runnable() {
                    @Override
                    public void run() {
                        tv.setText(out);
                        modelCheckBusy = false;
                    }
                });
            }
        }, "model-check").start();
    }

    public LinearLayout build() {
        LinearLayout body = ui.newBody();
        body.addView(ui.groupLabel("适配评估（当前主模型）"));
        body.addView(ui.hint("不只看「能不能加载」，还看它是不是干这活的那类模型：视觉模型拿来写代码、"
                + "上下文开得比可用内存还大，都会在这里点出来。"));
        modelCheckTv = new TextView(ctx);
        modelCheckTv.setTextSize(12.5f);
        modelCheckTv.setTextColor(ctx.getResources().getColor(R.color.text));
        modelCheckTv.setLineSpacing(Util.dp(ctx, 3), 1f);
        modelCheckTv.setText("点「重新评估」读取模型头与内存预算；不会阻塞文件列表。");
        body.addView(modelCheckTv);
        body.addView(ui.button("重新评估", new OnClickListener() {
            @Override
            public void onClick(View v) {
                refreshModelCheck();
            }
        }));

        body.addView(ui.groupLabel("模型文件（files/models）"));
        body.addView(ui.hint("这里能看到每个 gguf/bin 的体积和它当前的用途。设为主模型只改配置，不会立刻加载；"
                + "删除会先校验是否还被角色占用，被占用会同步解绑。"));
        LinearLayout mgrRow = new LinearLayout(ctx);
        mgrRow.setOrientation(LinearLayout.HORIZONTAL);
        mgrRow.addView(ui.button("📂 导入 gguf", new OnClickListener() {
            @Override
            public void onClick(View v) {
                host.pickGgufFile();
            }
        }));
        mgrRow.addView(ui.button("🔄 刷新列表", new OnClickListener() {
            @Override
            public void onClick(View v) {
                rebuildModelList();
                Toast.makeText(ctx, "已刷新", Toast.LENGTH_SHORT).show();
            }
        }));
        body.addView(mgrRow);
        modelListBox = new LinearLayout(ctx);
        modelListBox.setOrientation(LinearLayout.VERTICAL);
        body.addView(modelListBox);
        rebuildModelList();
        return body;
    }

    private String roleOf(String absPath) {
        StringBuilder sb = new StringBuilder();
        if (absPath.equals(prefs.modelPath())) sb.append("主模型 ");
        if (absPath.equals(prefs.str(Prefs.K_MMPROJ, ""))) sb.append("视觉投影器 ");
        if (absPath.equals(prefs.audioMmproj())) sb.append("音频投影器 ");
        if (absPath.equals(prefs.asrModel())) sb.append("语音转写 ");
        String[] roles = {"reader", "coder", "vision", "planner"};
        for (String r : roles) {
            if (absPath.equals(prefs.str("sub_" + r + "_path", ""))) sb.append("子·").append(r).append(' ');
        }
        return sb.length() == 0 ? "" : sb.toString().trim();
    }

    private void rebuildModelList() {
        if (modelListBox == null) return;
        final int gen = ++modelListGen;
        modelListBox.removeAllViews();
        modelListBox.addView(ui.hint("正在后台读取模型目录…列表马上出来，不会卡住设置页。"));
        final File dir = new File(ctx.getFilesDir(), "models");
        new Thread(new Runnable() {
            @Override
            public void run() {
                java.util.List<File> files = new java.util.ArrayList<File>();
                File[] fs = dir.listFiles();
                if (fs != null) {
                    for (File f : fs) {
                        if (f == null || f.isDirectory()) continue;
                        files.add(f);
                    }
                }
                java.util.Collections.sort(files, new java.util.Comparator<File>() {
                    public int compare(File a, File b) {
                        return Long.compare(b.length(), a.length());
                    }
                });
                // 目录异常大时也不至于把界面拖死：先按体积全量排序，再只留最大的前 100 个。
                // 原来是边读边截断，拿到的是目录顺序的前 100 个，最大的模型可能压根没进列表。
                if (files.size() > 100) {
                    files = new java.util.ArrayList<File>(files.subList(0, 100));
                }
                final java.util.List<File> found = files;
                modelListBox.post(new Runnable() {
                    @Override
                    public void run() {
                        if (gen != modelListGen || modelListBox == null) return;
                        modelListBox.removeAllViews();
                        if (found.isEmpty()) {
                            modelListBox.addView(ui.hint("files/models 里还没有模型文件。去「模型与推理」导入，或把 gguf 复制进来。"));
                            return;
                        }
                        renderModelCards(found);
                    }
                });
            }
        }, "model-list-scan").start();
    }

    private void renderModelCards(java.util.List<File> files) {
        for (final File f : files) {
            LinearLayout card = new LinearLayout(ctx);
            card.setOrientation(LinearLayout.VERTICAL);
            int p = Util.dp(ctx, 12);
            card.setPadding(p, p, p, p);
            card.setBackground(ui.roundFill(ctx.getResources().getColor(R.color.card), 18, true));
            LinearLayout.LayoutParams lp = new LinearLayout.LayoutParams(
                    LinearLayout.LayoutParams.MATCH_PARENT, LinearLayout.LayoutParams.WRAP_CONTENT);
            lp.bottomMargin = Util.dp(ctx, 9);
            modelListBox.addView(card, lp);

            TextView name = new TextView(ctx);
            name.setText(f.getName());
            name.setTextSize(13.5f);
            name.setTypeface(Typeface.DEFAULT_BOLD);
            name.setTextColor(ctx.getResources().getColor(R.color.text));
            card.addView(name);

            String role = roleOf(f.getAbsolutePath());
            TextView meta = new TextView(ctx);
            meta.setText(Util.humanSize(f.length()) + (role.length() > 0 ? " · " + role : " · 未绑定"));
            meta.setTextSize(11f);
            meta.setTextColor(role.length() > 0 ? 0xFF9CC4FF : ctx.getResources().getColor(R.color.sub));
            meta.setPadding(0, Util.dp(ctx, 3), 0, Util.dp(ctx, 6));
            card.addView(meta);

            LinearLayout btns = new LinearLayout(ctx);
            btns.setOrientation(LinearLayout.HORIZONTAL);
            btns.addView(ui.button("设为主模型", new OnClickListener() {
                public void onClick(View v) {
                    String lower = f.getName().toLowerCase(java.util.Locale.US);
                    if (lower.startsWith("mmproj") || lower.endsWith(".bin")) {
                        Toast.makeText(ctx, "这是投影器/语音文件，不能当主模型", Toast.LENGTH_LONG).show();
                        return;
                    }
                    prefs.setStr(Prefs.K_MODEL_PATH, f.getAbsolutePath());
                    // 主模型换了，视觉投影器必须跟着换：文本模型取消视觉，视觉模型自动配同目录的 mmproj
                    boolean vision = lower.contains("vl") || lower.contains("vision")
                            || lower.contains("omni") || lower.contains("llava") || lower.contains("minicpm-v");
                    if (vision) {
                        String cur = prefs.str(Prefs.K_MMPROJ, "");
                        if (cur.length() == 0 || !new java.io.File(cur).exists()) {
                            java.io.File mm = firstMmproj();
                            if (mm != null) prefs.setStr(Prefs.K_MMPROJ, mm.getAbsolutePath());
                        }
                        prefs.setB(Prefs.K_VISION, true);
                    } else {
                        prefs.setStr(Prefs.K_MMPROJ, "");
                        prefs.setB(Prefs.K_VISION, false);
                    }
                    // 大模型 + 过大上下文会直接吃掉内存：按文件体积压一档，留给 KV/检索证据
                    int curCtx = prefs.i(Prefs.K_CTX, Prefs.DEF_CTX);
                    long mb = f.length() / (1024 * 1024);
                    if (mb >= 3000 && curCtx > 8192) {
                        prefs.setI(Prefs.K_CTX, 8192);
                        Toast.makeText(ctx, "已把上下文压到 8192（" + mb + "MB 的模型留出 KV 空间）", Toast.LENGTH_LONG).show();
                    } else {
                        Toast.makeText(ctx, "已设为主模型：" + f.getName(), Toast.LENGTH_SHORT).show();
                    }
                    rebuildModelList();
                    refreshModelCheck();
                    if (host != null) host.unloadModel();
                }
            }));
            btns.addView(ui.button("删除", new OnClickListener() {
                public void onClick(View v) {
                    new android.app.AlertDialog.Builder(ctx)
                            .setTitle("删除模型文件")
                            .setMessage(f.getName() + "\n" + Util.humanSize(f.length())
                                    + "\n\n删除后需要重新放回才能用，确定吗？")
                            .setNegativeButton("取消", null)
                            .setPositiveButton("删除", new android.content.DialogInterface.OnClickListener() {
                                public void onClick(android.content.DialogInterface d, int w) {
                                    unbind(f.getAbsolutePath());
                                    if (!f.delete()) {
                                        Toast.makeText(ctx, "删除失败（文件被占用？先卸载模型）", Toast.LENGTH_LONG).show();
                                    }
                                    rebuildModelList();
                                }
                            }).show();
                }
            }));
            card.addView(btns);
        }
    }

    /** 删除前把引用这个文件的所有配置清掉，避免启动时加载一个不存在的路径。 */
    private java.io.File firstMmproj() {
        java.io.File dir = new java.io.File(prefs.modelPath()).getParentFile();
        if (dir == null) return null;
        java.io.File[] fs = dir.listFiles();
        if (fs == null) return null;
        for (java.io.File f : fs) {
            if (f.getName().toLowerCase(java.util.Locale.US).startsWith("mmproj") && f.getName().endsWith(".gguf")) return f;
        }
        return null;
    }

    private void unbind(String absPath) {
        if (absPath.equals(prefs.modelPath())) prefs.setStr(Prefs.K_MODEL_PATH, "");
        if (absPath.equals(prefs.str(Prefs.K_MMPROJ, ""))) prefs.setStr(Prefs.K_MMPROJ, "");
        if (absPath.equals(prefs.audioMmproj())) prefs.setStr(Prefs.K_AUDIO_MMPROJ, "");
        if (absPath.equals(prefs.asrModel())) prefs.setStr(Prefs.K_ASR_MODEL, "");
        String[] roles = {"reader", "coder", "vision", "planner"};
        for (String r : roles) {
            String k = "sub_" + r + "_path";
            if (absPath.equals(prefs.str(k, ""))) prefs.setStr(k, "");
        }
    }

    /** 模型文件有增删后刷新列表（导入 gguf 完成时由 Activity 调用）。 */
    public void refreshModels() {
        rebuildModelList();
    }
}
