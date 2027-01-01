package com.codeagent.local;

import android.app.AlertDialog;
import android.content.Context;
import android.content.DialogInterface;
import android.content.Intent;
import android.graphics.Typeface;
import android.net.Uri;
import android.os.Build;
import android.provider.Settings;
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

        /** 下载补齐用的文件：不设为主模型（投影器/whisper/向量/出图都走这条）。 */
        void downloadExtra(String url, String fileName);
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

    // ------------------------------------------------------------ 本机推荐搭配

    private LinearLayout planBox;
    private volatile boolean planPumping = false;
    private final List<ModelPlan.Need> planQueue = new ArrayList<ModelPlan.Need>();
    /** 后台算出来的「缺哪些」，点「补齐」时用；线程写、界面读。 */
    private volatile List<ModelPlan.Need> planMissing = new ArrayList<ModelPlan.Need>();

    // ------------------------------------------------------------ 本机扫描实况

    private LinearLayout scanBox;

    /**
     * 「为什么我自己下的模型检测不到」必须能在这里当场看出答案。
     *
     * <p>以前这一页只报一个总数，读不到目录和目录为空在界面上长得一模一样：
     * 没给「所有文件访问权限」时 Download 的 listFiles() 直接返回 null，
     * 扫描器连一个文件都看不到，而页面只写「本机没有模型」，用户只能以为检测坏了。
     * 现在逐个目录报：存在 / 读不到（缺权限）/ 找到几个，并按真实结果显示该不该去授权。</p>
     */
    private LinearLayout buildScanCard() {
        LinearLayout box = new LinearLayout(ctx);
        box.setOrientation(LinearLayout.VERTICAL);
        box.addView(ui.groupLabel("本机扫描实况（每次现算）"));
        box.addView(ui.hint("这一段按真实扫描结果生成：每个候选目录读没读到、找到几个模型文件、"
                + "有没有被系统权限挡住。App 自己下的、你从电脑拷的、网盘/微信存下来的都算在内。"));
        scanBox = new LinearLayout(ctx);
        scanBox.setOrientation(LinearLayout.VERTICAL);
        box.addView(scanBox);
        LinearLayout row = new LinearLayout(ctx);
        row.setOrientation(LinearLayout.HORIZONTAL);
        row.addView(ui.button("重新扫描", new OnClickListener() {
            @Override
            public void onClick(View v) {
                refreshScanReport(true);
            }
        }));
        row.addView(ui.button("授权所有文件访问", new OnClickListener() {
            @Override
            public void onClick(View v) {
                openAllFilesSetting();
            }
        }));
        row.addView(ui.button("加扫描目录", new OnClickListener() {
            @Override
            public void onClick(View v) {
                askAddScanDir();
            }
        }));
        box.addView(row);
        refreshScanReport(false);
        return box;
    }

    /** 重新扫描并渲染真实结果；fromButton 时额外提示一句（用户点了按钮，得知道扫完了）。 */
    private void refreshScanReport(final boolean fromButton) {
        final LinearLayout box = scanBox;
        if (box == null) return;
        box.removeAllViews();
        box.addView(ui.hint("正在扫描…"));
        new Thread(new Runnable() {
            @Override
            public void run() {
                final java.util.List<ModelPlan.DirStat> stats;
                final java.util.List<File> models;
                try {
                    stats = ModelPlan.report(ctx);
                    models = ModelPlan.scan(ctx);
                } catch (Throwable t) {
                    box.post(new Runnable() {
                        public void run() {
                            if (box != scanBox || box == null) return;
                            box.removeAllViews();
                            box.addView(ui.hint("扫描失败：" + t));
                        }
                    });
                    return;
                }
                box.post(new Runnable() {
                    @Override
                    public void run() {
                        if (box != scanBox || box == null) return;
                        box.removeAllViews();
                        int denied = 0;
                        int missing = 0;
                        int total = 0;
                        boolean truncated = false;
                        StringBuilder sb = new StringBuilder();
                        for (ModelPlan.DirStat s : stats) {
                            total += s.models;
                            if (s.truncated) truncated = true;
                            sb.append("· ").append(s.path).append('\n').append("　→ ");
                            if ("missing".equals(s.state)) {
                                missing++;
                                sb.append("目录不存在（还没建）");
                            } else if ("denied".equals(s.state)) {
                                denied++;
                                sb.append("读不到 —— 缺「所有文件访问权限」，这里的模型扫不到");
                            } else {
                                sb.append("读到 ").append(s.models).append(" 个模型文件")
                                        .append(s.truncated ? "（超过扫描上限，已截断）" : "");
                            }
                            sb.append('\n');
                        }
                        TextView tv = new TextView(ctx);
                        tv.setTextSize(12.5f);
                        tv.setTextColor(ctx.getResources().getColor(R.color.text));
                        tv.setLineSpacing(Util.dp(ctx, 2), 1f);
                        tv.setText(sb.toString().trim());
                        box.addView(tv);

                        // 结论句按真实结果拼：不写死「已就绪」也不写死「缺模型」
                        StringBuilder sum = new StringBuilder();
                        sum.append("一共 ").append(stats.size()).append(" 个候选目录，")
                                .append("实际读到 ").append(models.size()).append(" 个模型文件")
                                .append("（按文件去重后），共 ").append(total).append(" 次命中。");
                        if (denied > 0) {
                            sum.append("\n⚠ 有 ").append(denied)
                                    .append(" 个目录读不进来：这台机器还没给「所有文件访问权限」。"
                                            + "你自己下载到 Download 里的模型，现在一个都扫不到——"
                                            + "点上面「授权所有文件访问」，回来后点「重新扫描」。");
                        }
                        if (missing > 0) {
                            sum.append("\n· 有 ").append(missing)
                                    .append(" 个候选目录还不存在；把模型放进 Download 或 Download/gguf 会自动创建。");
                        }
                        if (truncated) {
                            sum.append("\n· 有目录文件太多，扫描被截断（只收前面一部分）；"
                                    + "把模型单独放一个文件夹，用「加扫描目录」指过去更稳。");
                        }
                        if (denied == 0 && !models.isEmpty()) {
                            sum.append("\n已读到 ").append(models.size())
                                    .append(" 个模型，下面「模型文件」里每个都会当场识别角色，不必重新下载。");
                        }
                        box.addView(ui.hint(sum.toString()));

                        // 自己放进来、不在推荐处方里的文件，直接点名（这就是「明明有却说没有」的那一格）
                        if (!models.isEmpty()) {
                            StringBuilder ex = new StringBuilder("本机模型清单：\n");
                            int shown = 0;
                            for (File f : models) {
                                if (shown >= 8) {
                                    ex.append("…共 ").append(models.size()).append(" 个，完整列表见下方\n");
                                    break;
                                }
                                ModelDetect.Info di = ModelDetect.identify(f);
                                ex.append("· ").append(f.getName()).append("  ")
                                        .append(Util.humanSize(f.length())).append(" · ")
                                        .append(di.text()).append('\n');
                                shown++;
                            }
                            box.addView(ui.hint(ex.toString().trim()));
                        }
                        if (fromButton) {
                            Toast.makeText(ctx, "扫描完成：读到 " + models.size() + " 个模型文件",
                                    Toast.LENGTH_SHORT).show();
                        }
                    }
                });
            }
        }, "scan-report").start();
    }

    /** 手动登记一个额外扫描目录：用户把模型放在 Download 之外时，把路径告诉扫描器。 */
    private void askAddScanDir() {
        final android.widget.EditText et = new android.widget.EditText(ctx);
        et.setHint("/sdcard/我的模型");
        et.setText(prefs.str(Prefs.K_SCAN_DIRS, ""));
        new AlertDialog.Builder(ctx)
                .setTitle("加扫描目录")
                .setMessage("填手机上的绝对路径，多个用分号隔开，例如：\n/sdcard/我的模型;/sdcard/Download/LLM")
                .setView(et)
                .setPositiveButton("保存", new DialogInterface.OnClickListener() {
                    @Override
                    public void onClick(DialogInterface d, int w) {
                        String raw = et.getText().toString().trim();
                        java.util.List<String> ok = new ArrayList<String>();
                        java.util.List<String> bad = new ArrayList<String>();
                        StringBuilder why = new StringBuilder();
                        for (String one : raw.split(";")) {
                            String p = one == null ? "" : one.trim();
                            if (p.length() == 0) continue;
                            File dir = new File(p);
                            boolean real = dir.isDirectory();
                            // 把判定依据落到日志：登记失败时能立刻看出是路径不存在、还是权限读不到，
                            // 不靠猜（用户已经吃过「说是加了其实没加」的亏）。
                            App.append("debug_models.txt", "[加扫描目录] " + p
                                    + " isDirectory=" + real + " exists=" + dir.exists()
                                    + " readable=" + dir.canRead());
                            if (real) {
                                ok.add(p);
                            } else {
                                bad.add(p);
                                why.append(p).append('：');
                                if (!dir.exists()) why.append("这个路径不存在");
                                else if (!dir.canRead()) why.append("存在但读不到（缺文件访问权限或不是可读目录）");
                                else why.append("不是文件夹");
                                why.append('\n');
                            }
                        }
                        StringBuilder sb = new StringBuilder();
                        for (String p : ok) sb.append(p).append(';');
                        prefs.setStr(Prefs.K_SCAN_DIRS, sb.toString());
                        refreshScanReport(true);
                        rebuildModelList();
                        String msg = ok.isEmpty() ? "一个都没登记" : "已登记 " + ok.size() + " 个目录";
                        if (why.length() > 0) msg += "\n没登记的原因：\n" + why;
                        Toast.makeText(ctx, msg, Toast.LENGTH_LONG).show();
                    }
                })
                .setNegativeButton("取消", null)
                .show();
    }


    private LinearLayout storeBox;
    private TextView storeState;

    /**
     * 模型存哪儿：以前写死在应用私有目录，文件管理器根本看不到，
     * 用户下完几个 G 在「下载」里翻不到，以为没下成功。
     */
    private LinearLayout buildStoreCard() {
        LinearLayout box = new LinearLayout(ctx);
        box.setOrientation(LinearLayout.VERTICAL);
        box.addView(ui.groupLabel("模型存放位置"));
        box.addView(ui.hint("模型下到哪儿由这里决定。选「下载文件夹」后，用手机文件管理器打开"
                + "内部存储 → Download → gguf 就能看到下好的模型。"));
        storeState = new TextView(ctx);
        storeState.setTextSize(12.5f);
        storeState.setTextColor(ctx.getResources().getColor(R.color.text));
        storeState.setLineSpacing(Util.dp(ctx, 3), 1f);
        box.addView(storeState);
        storeBox = box;

        LinearLayout row = new LinearLayout(ctx);
        row.setOrientation(LinearLayout.HORIZONTAL);
        row.addView(ui.button("下载文件夹", new OnClickListener() {
            @Override
            public void onClick(View v) {
                ModelDir.setMode(ctx, ModelDir.MODE_DL);
                refreshStoreState();
                rebuildModelList();
                if (!ModelDir.canUseDl(ctx)) {
                    Toast.makeText(ctx, "还差一步：给「所有文件访问权限」才能真正写进下载文件夹",
                            Toast.LENGTH_LONG).show();
                    openAllFilesSetting();
                } else {
                    Toast.makeText(ctx, "已切到下载文件夹，之后下载的模型都会进 Download/gguf",
                            Toast.LENGTH_SHORT).show();
                }
            }
        }));
        row.addView(ui.button("应用私有", new OnClickListener() {
            @Override
            public void onClick(View v) {
                ModelDir.setMode(ctx, ModelDir.MODE_PRIV);
                refreshStoreState();
                rebuildModelList();
                Toast.makeText(ctx, "已切到应用私有目录（文件管理器看不到）", Toast.LENGTH_SHORT).show();
            }
        }));
        box.addView(row);

        LinearLayout row2 = new LinearLayout(ctx);
        row2.setOrientation(LinearLayout.HORIZONTAL);
        row2.addView(ui.button("去授权", new OnClickListener() {
            @Override
            public void onClick(View v) {
                openAllFilesSetting();
            }
        }));
        row2.addView(ui.button("把模型搬过来", new OnClickListener() {
            @Override
            public void onClick(View v) {
                moveModels();
            }
        }));
        box.addView(row2);
        refreshStoreState();
        return box;
    }

    private void refreshStoreState() {
        if (storeState == null) return;
        storeState.setText(ModelDir.describe(ctx));
    }

    /** 跳系统「所有文件访问权限」页；没这页的机器退到应用详情页。 */
    private void openAllFilesSetting() {
        try {
            Intent it;
            if (Build.VERSION.SDK_INT >= 30) {
                it = new Intent(Settings.ACTION_MANAGE_APP_ALL_FILES_ACCESS_PERMISSION,
                        Uri.parse("package:" + ctx.getPackageName()));
            } else {
                it = new Intent(Settings.ACTION_APPLICATION_DETAILS_SETTINGS,
                        Uri.parse("package:" + ctx.getPackageName()));
            }
            it.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
            ctx.startActivity(it);
        } catch (Throwable t) {
            try {
                Intent it2 = new Intent(Settings.ACTION_MANAGE_ALL_FILES_ACCESS_PERMISSION);
                it2.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
                ctx.startActivity(it2);
            } catch (Throwable t2) {
                Toast.makeText(ctx, "这台机器没有这个设置页，去 系统设置 → 应用 → AI 码匠 → 权限 里找"
                        + "「所有文件访问」", Toast.LENGTH_LONG).show();
            }
        }
    }

    /** 把另一个目录里的模型搬进当前目录（不覆盖同名），大文件放后台线程。 */
    private void moveModels() {
        final File to = ModelDir.dir(ctx);
        Toast.makeText(ctx, "开始搬迁，模型大的话要等一会儿…", Toast.LENGTH_SHORT).show();
        new Thread(new Runnable() {
            @Override
            public void run() {
                final int n = ModelDir.migrate(ctx, new String[]{".gguf", ".bin", ".safetensors", ".onnx"});
                if (storeBox == null) return;
                storeBox.post(new Runnable() {
                    @Override
                    public void run() {
                        refreshStoreState();
                        rebuildModelList();
                        Toast.makeText(ctx, n > 0
                                        ? "搬了 " + n + " 个文件到 " + to.getAbsolutePath()
                                        : "没有可搬的文件（或目标目录里已有同名文件）",
                                Toast.LENGTH_LONG).show();
                    }
                });
            }
        }, "model-migrate").start();
    }

    private LinearLayout buildPlanCard() {        LinearLayout box = new LinearLayout(ctx);
        box.setOrientation(LinearLayout.VERTICAL);
        box.addView(ui.groupLabel("本机推荐搭配"));
        box.addView(ui.hint("按这台机器此刻的可用内存现算，不是写死的档位。每项都写明走哪条链路、"
                + "缺哪个文件会让哪个功能用不了。"));
        planBox = new LinearLayout(ctx);
        planBox.setOrientation(LinearLayout.VERTICAL);
        box.addView(planBox);

        LinearLayout row = new LinearLayout(ctx);
        row.setOrientation(LinearLayout.HORIZONTAL);
        row.addView(ui.button("补齐缺的模型", new OnClickListener() {
            @Override
            public void onClick(View v) {
                confirmFill();
            }
        }));
        row.addView(ui.button("重算", new OnClickListener() {
            @Override
            public void onClick(View v) {
                refreshPlan();
                Toast.makeText(ctx, "已按当前可用内存重算", Toast.LENGTH_SHORT).show();
            }
        }));
        box.addView(row);
        refreshPlan();
        return box;
    }

    private void refreshPlan() {
        final LinearLayout box = planBox;
        if (box == null) return;
        box.removeAllViews();
        box.addView(ui.hint("正在按本机内存算搭配…"));
        new Thread(new Runnable() {
            @Override
            public void run() {
                final ModelPlan.Plan p = ModelPlan.build(ctx);
                // 每个文件只需判断一次：同一份主模型会被「对话 / 看图 / 看视频」三处引用
                // 存三态（没有 / 残缺 / 完整），不是布尔 —— 残包也算「没有」，否则会跳过不补
                final java.util.Map<String, Integer> has = new java.util.HashMap<String, Integer>();
                final java.util.Map<String, String> notes = new java.util.HashMap<String, String>();
                final List<ModelPlan.Need> missing = new ArrayList<ModelPlan.Need>();
                for (ModelPlan.Capability c : p.caps) {
                    for (ModelPlan.Need n : c.needs) {
                        if (has.containsKey(n.file)) continue;
                        int st = ModelPlan.stateOf(ctx, n);
                        has.put(n.file, st);
                        if (!notes.containsKey(n.file)) notes.put(n.file, ModelPlan.note(ctx, n));
                        if (st != ModelPlan.ST_OK) {
                            boolean dup = false;
                            for (ModelPlan.Need m : missing) if (m.file.equals(n.file)) dup = true;
                            if (!dup) missing.add(n);
                        }
                    }
                }
                final java.util.Map<String, Integer> hasFinal = has;
                final java.util.Map<String, String> notesFinal = notes;
                final List<ModelPlan.Need> missingFinal = missing;
                // 处方之外、用户自己放进来的模型：以前清单只认处方文件名，这些文件在「补齐」页里
                // 一个字都不出现，用户会觉得「明明在手机上，检测不到」。这里单独列出来（识别在后台算好）。
                final List<String> extraLines = new ArrayList<String>();
                try {
                    java.util.Set<String> planned = new java.util.HashSet<String>();
                    for (ModelPlan.Capability c : p.caps) {
                        for (ModelPlan.Need n : c.needs) planned.add(n.file);
                    }
                    List<java.io.File> extras = new ArrayList<java.io.File>();
                    for (java.io.File f : ModelPlan.scan(ctx)) {
                        if (planned.contains(f.getName())) continue;
                        extras.add(f);
                    }
                    java.util.Collections.sort(extras, new java.util.Comparator<java.io.File>() {
                        public int compare(java.io.File a, java.io.File b) {
                            return Long.compare(b.length(), a.length());
                        }
                    });
                    for (java.io.File f : extras) {
                        ModelDetect.Info di = ModelDetect.identify(f);
                        extraLines.add(f.getName() + "  " + Util.humanSize(f.length())
                                + " · 识别为" + di.label);
                    }
                } catch (Throwable ignored) {
                }
                box.post(new Runnable() {
                    @Override
                    public void run() {
                        if (box != planBox) return;
                        planMissing = missingFinal;
                        renderPlan(p, hasFinal, notesFinal, missingFinal, extraLines);
                    }
                });
            }
        }, "model-plan").start();
    }

    private void renderPlan(ModelPlan.Plan p, java.util.Map<String, Integer> has,
                            java.util.Map<String, String> notes,
                            List<ModelPlan.Need> missing,
                            List<String> extraLines) {
        LinearLayout box = planBox;
        if (box == null) return;
        box.removeAllViews();

        // 主模型会被「对话 / 看图 / 看视频」三处引用，这里按文件去重，否则合计体积会虚高几倍
        java.util.Set<String> seen = new java.util.HashSet<String>();
        int total = 0;
        int ready = 0;
        int partial = 0;
        double sumGb = 0;
        for (ModelPlan.Capability c : p.caps) {
            for (ModelPlan.Need n : c.needs) {
                if (!seen.add(n.file)) continue;
                total++;
                sumGb += n.gb;
                int st = has.get(n.file) == null ? ModelPlan.ST_NONE : has.get(n.file);
                if (st == ModelPlan.ST_OK) ready++;
                else if (st == ModelPlan.ST_PARTIAL) partial++;
            }
        }
        TextView head = new TextView(ctx);
        head.setTextSize(13f);
        head.setTextColor(ctx.getResources().getColor(R.color.text));
        head.setText(p.tier + "\n可用内存 " + ModelPlan.fmtGb(p.availMb)
                + " / 物理 " + ModelPlan.fmtGb(p.totalMb)
                + " · 这套合计约 " + String.format(Locale.US, "%.1f", sumGb) + "G（同一份文件只算一次）"
                + " · 已就位 " + ready + "/" + total + " 个文件"
                + (partial > 0 ? "（另有 " + partial + " 个残缺，需重下）" : ""));
        head.setLineSpacing(Util.dp(ctx, 2), 1f);
        box.addView(head);

        for (ModelPlan.Capability c : p.caps) {
            StringBuilder sb = new StringBuilder();
            sb.append("■ ").append(c.title).append('\n');
            sb.append("　走法：").append(c.engine).append('\n');
            for (ModelPlan.Need n : c.needs) {
                int st = has.get(n.file) == null ? ModelPlan.ST_NONE : has.get(n.file);
                String mark;
                if (st == ModelPlan.ST_OK) mark = "✅ ";
                else if (st == ModelPlan.ST_PARTIAL) mark = "⚠ 残缺·需重下 ";
                else mark = "⬇ ";
                sb.append("　").append(mark).append(n.role).append(' ')
                        .append(n.file).append(' ').append(String.format(Locale.US, "%.2f", n.gb)).append('G')
                        .append(n.optional ? "（可选）" : "")
                        .append(realSize(notes, n))
                        .append('\n');
            }
            if (!allReady(c, has)) {
                sb.append("　缺了会怎样：").append(c.missing);
            } else {
                sb.append("　状态：齐全，这一项可以直接用");
            }
            TextView tv = new TextView(ctx);
            tv.setTextSize(12.5f);
            tv.setTextColor(ctx.getResources().getColor(R.color.text));
            tv.setLineSpacing(Util.dp(ctx, 2), 1f);
            tv.setText(sb.toString());
            LinearLayout card = new LinearLayout(ctx);
            card.setOrientation(LinearLayout.VERTICAL);
            card.setPadding(Util.dp(ctx, 10), Util.dp(ctx, 8), Util.dp(ctx, 10), Util.dp(ctx, 8));
            card.addView(tv);
            box.addView(card);
        }

        if (missing.isEmpty()) {
            box.addView(ui.hint("这套已经齐了。去「模型与推理」把主模型、投影器、向量、转写分别选上即可。"));
        } else {
            double lack = 0;
            for (ModelPlan.Need n : missing) lack += n.gb;
            box.addView(ui.hint("还缺 " + missing.size() + " 个文件，合计约 "
                    + String.format(Locale.US, "%.1f", lack) + "G。点「补齐缺的模型」会一个一个下，"
                    + "下完不自动改你的主模型设置。"));
        }
        // 这张卡只管「文件在不在」，不管「挂到哪个角色」——不然用户补完发现子智能体还是空的
        box.addView(ui.hint("注意：这张卡只看文件在不在。子模型下完后，还要去「设置 → 子智能体」把它挂到"
                + "reader / coder / vision / planner 上才会生效（那一页有「一键挂载」按钮）。"));

        // 自己放进来的模型（不在处方里）单独列：这是「已经存在的模型检查不出来」最容易踩的一格
        if (extraLines != null && !extraLines.isEmpty()) {
            StringBuilder sb = new StringBuilder();
            sb.append("本机还有 ").append(extraLines.size())
                    .append(" 个模型不在上面的处方里（你自己拷/下进来的，一样能用）：\n");
            int shown = 0;
            for (String line : extraLines) {
                if (shown >= 12) {
                    sb.append("…另外 ").append(extraLines.size() - 12).append(" 个，去「模型文件」看全部\n");
                    break;
                }
                sb.append("· ").append(line).append('\n');
                shown++;
            }
            sb.append("去下面「模型文件」把它们设成主模型，或用「🔧 绑定到…」挂到对应槽位，不用重新下载。");
            TextView tvExtra = new TextView(ctx);
            tvExtra.setTextSize(12.5f);
            tvExtra.setTextColor(ctx.getResources().getColor(R.color.text));
            tvExtra.setLineSpacing(Util.dp(ctx, 2), 1f);
            tvExtra.setPadding(0, Util.dp(ctx, 8), 0, 0);
            tvExtra.setText(sb.toString());
            box.addView(tvExtra);
        }
    }

    /** 本机实际用哪份文件顶：让「已就位」可核对，而不是只说一句存在。 */
    private static String realSize(java.util.Map<String, String> notes, ModelPlan.Need n) {
        String s = notes == null ? null : notes.get(n.file);
        if (s == null || s.length() == 0) return "";
        return "（" + s + "）";
    }

    private static boolean allReady(ModelPlan.Capability c, java.util.Map<String, Integer> has) {
        for (ModelPlan.Need n : c.needs) {
            Integer st = has.get(n.file);
            if (st == null || st != ModelPlan.ST_OK) return false;
        }
        return true;
    }

    private void confirmFill() {
        final List<ModelPlan.Need> miss = planMissing;
        if (miss == null || miss.isEmpty()) {
            Toast.makeText(ctx, "没有缺的模型，这套是齐的", Toast.LENGTH_SHORT).show();
            return;
        }
        StringBuilder sb = new StringBuilder();
        double sum = 0;
        for (ModelPlan.Need n : miss) {
            sb.append("· ").append(n.file).append("  ")
                    .append(String.format(Locale.US, "%.2f", n.gb)).append("G")
                    .append(n.optional ? "（可选）" : "").append('\n');
            sum += n.gb;
        }
        sb.append("\n合计约 ").append(String.format(Locale.US, "%.1f", sum))
                .append("G，下载后不会自动改你现在的模型设置。\n")
                .append("手机里已有但体积不对的残包，会被删掉重下。");
        new AlertDialog.Builder(ctx)
                .setTitle("补齐 " + miss.size() + " 个文件")
                .setMessage(sb.toString())
                .setPositiveButton("开始下载", new DialogInterface.OnClickListener() {
                    @Override
                    public void onClick(DialogInterface d, int w) {
                        planQueue.clear();
                        planQueue.addAll(miss);
                        if (ModelDownload.busy()) {
                            Toast.makeText(ctx, "已经有下载在跑，等它下完再点", Toast.LENGTH_LONG).show();
                            return;
                        }
                        planPumping = true;
                        pumpNext();
                    }
                })
                .setNegativeButton("取消", null)
                .show();
    }

    /** 一次只能下一个（下载器是单任务），下一个前先等上一个落地。 */
    private void pumpNext() {
        final LinearLayout box = planBox;
        if (!planPumping || box == null) return;
        if (planQueue.isEmpty()) {
            planPumping = false;
            Toast.makeText(ctx, "缺的模型都下完了，回到列表刷新看看", Toast.LENGTH_LONG).show();
            refreshPlan();
            return;
        }
        if (ModelDownload.busy()) {
            box.postDelayed(new Runnable() {
                @Override
                public void run() {
                    pumpNext();
                }
            }, 3000);
            return;
        }
        ModelPlan.Need n = planQueue.remove(0);
        host.downloadExtra(n.url, n.file);
        Toast.makeText(ctx, "开始下载 " + n.file + "，还剩 " + planQueue.size() + " 个",
                Toast.LENGTH_SHORT).show();
        box.postDelayed(new Runnable() {
            @Override
            public void run() {
                pumpNext();
            }
        }, 5000);
    }

    public LinearLayout build() {
        LinearLayout body = ui.newBody();
        body.addView(buildScanCard());
        body.addView(buildStoreCard());
        body.addView(buildPlanCard());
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

        body.addView(ui.groupLabel("模型文件（本机全部候选目录）"));
        body.addView(ui.hint("每个文件都会当场识别：这是对话模型、视觉投影器、转写、向量、出图还是音乐——"
                + "依据是文件名 + gguf 头（arch / 池化方式 / 对话模板）+ 体积，跟「是不是 App 自己下过的」无关。"
                + "自己从电脑拷进来、网盘/微信存下来的 gguf 一样能被认出来。"
                + "设为主模型只改配置，不会立刻加载；删除会先校验是否还被角色占用，被占用会同步解绑。"));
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
        if (absPath.equals(prefs.embedModel())) sb.append("向量模型 ");
        if (absPath.equals(prefs.str(Prefs.K_IMAGE_LOCAL_MODEL, ""))) sb.append("本地出图 ");
        if (absPath.equals(prefs.str(Prefs.K_IMAGE_LOCAL_LLM, ""))) sb.append("出图文本编码器 ");
        if (absPath.equals(prefs.str(Prefs.K_IMAGE_LOCAL_VAE, ""))) sb.append("出图 VAE ");
        if (absPath.equals(prefs.str(Prefs.K_MUSIC_LOCAL_MODEL, ""))) sb.append("本地音乐 ");
        if (absPath.equals(prefs.translateModel())) sb.append("翻译模型 ");
        // 槽位没填、但引擎会自己按目录/家族名认出来：不写清楚就会出现「能力卡说出图已就绪，
        // 模型列表却说这个文件未绑定」的自相矛盾。这里按实际解析结果标成「自动识别」。
        if (!absPath.equals(prefs.str(Prefs.K_IMAGE_LOCAL_MODEL, ""))
                && autoImage != null && absPath.equals(autoImage.getAbsolutePath())) {
            sb.append("本地出图（自动识别） ");
        }
        if (!absPath.equals(prefs.str(Prefs.K_MUSIC_LOCAL_MODEL, ""))
                && autoMusic != null && absPath.equals(autoMusic.getAbsolutePath())) {
            sb.append("本地音乐（自动识别） ");
        }
        // 向量同理：embed_model_path 空着时 Embed 会自己按家族名挑一个，能力卡已经算它「已就绪」，
        // 列表也必须认出同一个文件，否则又变成「卡说就绪、列表说未绑定」。
        if (!absPath.equals(prefs.embedModel())
                && autoEmbed != null && absPath.equals(autoEmbed.getAbsolutePath())) {
            sb.append("向量检索（自动识别） ");
        }
        String[] roles = {"reader", "coder", "vision", "planner"};
        for (String r : roles) {
            if (absPath.equals(prefs.str(Prefs.subKey(r), ""))) sb.append("子·").append(r).append(' ');
        }
        return sb.length() == 0 ? "" : sb.toString().trim();
    }

    /** 渲染列表前在后台解析一次，避免每个文件都去扫目录。 */
    private java.io.File autoImage = null;
    private java.io.File autoMusic = null;
    private java.io.File autoEmbed = null;

    /** 跟能力卡同一套口径：名字像向量模型的 gguf 里挑体积最小的那个（省内存）。 */
    private java.io.File pickAutoEmbed(java.util.List<File> files) {
        String[] marks = {"embed", "bge", "gte", "m3e", "text2vec", "e5", "nomic", "mxbai", "jina"};
        java.io.File best = null;
        for (File f : files) {
            if (f == null || !f.isFile()) continue;
            String n = f.getName().toLowerCase(java.util.Locale.US);
            if (!n.endsWith(".gguf")) continue;
            boolean hit = false;
            for (String k : marks) { if (n.contains(k)) { hit = true; break; } }
            if (!hit) continue;
            if (best == null || f.length() < best.length()) best = f;
        }
        return best;
    }

    private void rebuildModelList() {
        if (modelListBox == null) return;
        final int gen = ++modelListGen;
        modelListBox.removeAllViews();
        modelListBox.addView(ui.hint("正在后台读取本机全部模型目录…列表马上出来，不会卡住设置页。"));
        final File[] dirs = ModelPlan.searchDirs(ctx);
        new Thread(new Runnable() {
            @Override
            public void run() {
                java.util.List<File> files = new java.util.ArrayList<File>();
                final int[] total = new int[]{0};
                // 以前只扫「生效目录 + 另一个官方目录」：用户把 gguf 丢在 Download 根、Documents、
                // 外部 models 目录时，界面上永远看不到，会被当成「没这个模型」。
                // 现在把 ModelPlan.searchDirs（App 目录 + 下载/文档/外部 models）全扫一遍，并逐个目录报数。
                final StringBuilder scope = new StringBuilder();
                // 同一个文件会被多个目录扫到（Download 根递归下去就是 Download/gguf；
                // /sdcard 与 /storage/emulated/0 是同一处的两个名字），不按真实路径去重，
                // 列表里每个模型都会重复一张卡，按体积算的合计也跟着翻倍。
                final java.util.HashSet<String> seen = new java.util.HashSet<String>();
                for (File d : dirs) {
                    if (d == null) continue;
                    java.util.List<File> one = new java.util.ArrayList<File>();
                    int[] t2 = new int[]{0};
                    scanModels(d, one, 0, t2);
                    int added = 0;
                    for (File f : one) {
                        String rp;
                        try {
                            rp = f.getCanonicalPath();
                        } catch (Throwable ignored) {
                            rp = f.getAbsolutePath();
                        }
                        if (!seen.add(rp)) continue;
                        files.add(f);
                        added++;
                    }
                    scope.append("· ").append(d.getAbsolutePath())
                            .append(" → 新增 ").append(added).append(" 个\n");
                }
                java.util.Collections.sort(files, new java.util.Comparator<File>() {
                    public int compare(File a, File b) {
                        return Long.compare(b.length(), a.length());
                    }
                });
                // 目录异常大时也不至于把界面拖死：先按体积全量排序，再留最大的前 500 个。
                final int all = seen.size();
                if (files.size() > 500) {
                    files = new java.util.ArrayList<File>(files.subList(0, 500));
                }
                final java.util.List<File> found = files;
                final int totalCount = all;
                final String scopeTxt = scope.toString();
                // 列表要跟能力卡说同一套话：把引擎自己认出来的出图/音乐模型先解析一次
                try { autoImage = ImageLocal.model(prefs); } catch (Throwable ignored) { autoImage = null; }
                try { autoMusic = MusicLocal.model(prefs); } catch (Throwable ignored) { autoMusic = null; }
                try { autoEmbed = pickAutoEmbed(files); } catch (Throwable ignored) { autoEmbed = null; }
                modelListBox.post(new Runnable() {
                    @Override
                    public void run() {
                        if (gen != modelListGen || modelListBox == null) return;
                        modelListBox.removeAllViews();
                        if (found.isEmpty()) {
                            modelListBox.addView(ui.hint("本机候选目录里一个模型都没有。扫过的位置：\n"
                                    + scopeTxt
                                    + "把 gguf 拷到 Download 或 Download/gguf 下，或用上面的「导入 gguf」挑一个，"
                                    + "下次刷新就会出现在这里。"));
                            return;
                        }
                        if (totalCount > found.size()) {
                            modelListBox.addView(ui.hint("一共 " + totalCount + " 个模型文件，这里按体积显示最大的 "
                                    + found.size() + " 个；其余不在列表里，需要清理时按路径自己删。"));
                        }
                        modelListBox.addView(ui.hint("检测范围（不挑来源：App 下的、自己拷的、网盘/微信存下来的都算）：\n"
                                + scopeTxt));
                        renderModelCards(found);
                    }
                });
            }
        }, "model-list-scan").start();
    }

    /** 模型本体才算模型：日志、截图、apk、json 不进这个列表（扩到 Download 根以后尤其必要）。 */
    private static final String[] MODEL_EXT = {
            ".gguf", ".bin", ".safetensors", ".ckpt", ".pth", ".onnx"
    };

    /** 递归收集模型文件：子目录里的也算，只认模型本体、且体积过 4MB（占位文件不是模型）。 */
    private static void scanModels(File dir, java.util.List<File> out, int depth, int[] total) {
        if (dir == null || depth > 4) return;
        File[] fs = dir.listFiles();
        if (fs == null) return;
        for (File f : fs) {
            if (f == null) continue;
            if (f.isDirectory()) {
                scanModels(f, out, depth + 1, total);
                continue;
            }
            String n = f.getName().toLowerCase(java.util.Locale.US);
            boolean isModel = false;
            for (String e : MODEL_EXT) { if (n.endsWith(e)) { isModel = true; break; } }
            if (!isModel) continue;
            if (f.length() < 4L * 1024 * 1024) continue;
            out.add(f);
            total[0]++;
        }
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
            // 识别结果：这个文件本身是什么（名字 + gguf 头 + 体积三条证据），跟「我们有没有下过它」无关。
            final ModelDetect.Info di = ModelDetect.identify(f);
            TextView meta = new TextView(ctx);
            meta.setText(Util.humanSize(f.length()) + (role.length() > 0 ? " · " + role : " · 未绑定"));
            meta.setTextSize(11f);
            meta.setTextColor(role.length() > 0 ? 0xFF9CC4FF : ctx.getResources().getColor(R.color.sub));
            meta.setPadding(0, Util.dp(ctx, 3), 0, Util.dp(ctx, 2));
            card.addView(meta);

            TextView ident = new TextView(ctx);
            ident.setText("识别：" + di.text());
            ident.setTextSize(11f);
            ident.setTextColor(di.chat ? 0xFF7BD88F : 0xFFE0B060);
            ident.setPadding(0, 0, 0, Util.dp(ctx, 6));
            card.addView(ident);

            LinearLayout btns = new LinearLayout(ctx);
            btns.setOrientation(LinearLayout.HORIZONTAL);
            // 按钮文字跟着识别结果走：一个 mmproj 上写着「设为主模型」，用户点了才发现是投影器，
            // 这种自相矛盾的界面以前就有——现在写成它自己的角色名，点下去也进它自己的槽位。
            String mainBtn;
            switch (di.slot) {
                case ModelDetect.VISION: mainBtn = "设为视觉投影器"; break;
                case ModelDetect.AUDIO_PROJ: mainBtn = "设为音频投影器"; break;
                case ModelDetect.ASR: mainBtn = "设为转写模型"; break;
                case ModelDetect.EMB: mainBtn = "设为向量模型"; break;
                case ModelDetect.SD: mainBtn = "设为出图模型"; break;
                case ModelDetect.MUSIC: mainBtn = "设为音乐模型"; break;
                default: mainBtn = "设为主模型";
            }
            btns.addView(ui.button(mainBtn, new OnClickListener() {
                public void onClick(View v) {
                    String lower = f.getName().toLowerCase(java.util.Locale.US);
                    // 先按真实识别结果路由：投影器 / whisper / 向量 / 出图 / 音乐一律绑到它自己的槽位，
                    // 只有真被认成对话模型的才动主模型。
                    // 以前只按文件名里几个关键词判，自己拷进来的文件（名字里没有这些词）会被当成对话模型
                    // 顶到主模型槽位上，对话页直接加载失败，而自检还看不出来是谁干的。
                    String slotKey = slotKeyOfSlot(di.slot);
                    if (slotKey == null) slotKey = mediaSlotOf(lower);
                    if (slotKey != null) {
                        prefs.setStr(slotKey, f.getAbsolutePath());
                        if (Prefs.K_EMBED_MODEL.equals(slotKey)) com.codeagent.local.Embed.release();
                        if (Prefs.K_ASR_MODEL.equals(slotKey)) prefs.setB(Prefs.K_ASR_ON, true);
                        if (Prefs.K_AUDIO_MMPROJ.equals(slotKey)) prefs.setB(Prefs.K_AUDIO_NATIVE, true);
                        Toast.makeText(ctx, "识别为" + di.label + "，已绑到它自己的槽位，没有顶替主模型："
                                + f.getName(), Toast.LENGTH_LONG).show();
                        rebuildModelList();
                        refreshModelCheck();
                        return;
                    }
                    if (lower.startsWith("mmproj") || lower.endsWith(".bin")) {
                        Toast.makeText(ctx, "这是投影器/语音文件，不能当主模型", Toast.LENGTH_LONG).show();
                        return;
                    }
                    prefs.setStr(Prefs.K_MODEL_PATH, f.getAbsolutePath());
                    // 主模型换了，视觉投影器必须跟着换：文本模型取消视觉，视觉模型自动配同目录的 mmproj
                    // Qwen3.5 全系原生多模态、Gemma 4 带视觉塔，但文件名里没有 "vl" 字样，
                    // 只按 "vl/vision" 判定会把它们的图片能力当成纯文本模型关掉。
                    boolean vision = lower.contains("vl") || lower.contains("vision")
                            || lower.contains("omni") || lower.contains("llava") || lower.contains("minicpm-v")
                            || lower.contains("qwen3.5") || lower.contains("qwen35")
                            || lower.contains("gemma-4") || lower.contains("gemma4");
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
                    long mb = f.length() / (1024 * 1024);
                    int curCtx = prefs.i(Prefs.K_CTX, Prefs.DEF_CTX);
                    if (mb >= 3000 && curCtx > 8192) {
                        // 上下文多大由用户自己决定，这里只提醒、不改。以前会直接压到 8192，
                        // 用户明确要求「性能不设限、参数由我定」，代码不该替人做决定。
                        Toast.makeText(ctx, "已设为主模型：" + f.getName() + "（" + mb + "MB）。"
                                + "这个体积配 " + curCtx + " 上下文可能吃紧，要调的话去「模型与推理」自己改。",
                                Toast.LENGTH_LONG).show();
                    } else {
                        Toast.makeText(ctx, "已设为主模型：" + f.getName(), Toast.LENGTH_SHORT).show();
                    }
                    rebuildModelList();
                    refreshModelCheck();
                    if (host != null) host.unloadModel();
                }
            }));
            // 已经认出是向量模型的，上面那颗按钮就叫「设为向量模型」了，不再重复摆一颗一样的
            if (di.slot != ModelDetect.EMB) btns.addView(ui.button("设为向量", new OnClickListener() {
                public void onClick(View v) {
                    String lower = f.getName().toLowerCase(java.util.Locale.US);
                    if (lower.startsWith("mmproj") || lower.endsWith(".bin")) {
                        Toast.makeText(ctx, "投影器和语音文件不能当向量模型", Toast.LENGTH_LONG).show();
                        return;
                    }
                    prefs.setStr(Prefs.K_EMBED_MODEL, f.getAbsolutePath());
                    // 换了向量模型必须先把旧的释放掉：不释放的话手里还攥着旧句柄，
                    // 以后的相似度检索会一直用旧模型算，跟新选的模型对不上。
                    com.codeagent.local.Embed.release();
                    Toast.makeText(ctx, "已设为向量模型：" + f.getName()
                            + "（对话页重新进入后生效）", Toast.LENGTH_LONG).show();
                    rebuildModelList();
                }
            }));
            // 能不能拿来当翻译：只要被识别成对话模型就行（翻译本质是「按指令改写文字」）。
            // 以前这个能力根本没有自己的槽位，用户想换翻译模型只能把主模型换掉。
            if (di.chat) {
                btns.addView(ui.button("设为翻译模型", new OnClickListener() {
                    public void onClick(View v) {
                        prefs.setStr(Prefs.K_TRANSLATE_MODEL, f.getAbsolutePath());
                        Toast.makeText(ctx, "已设为翻译模型：" + f.getName()
                                + "（只给输入框「译」用，主模型不变）", Toast.LENGTH_LONG).show();
                        rebuildModelList();
                    }
                }));
            }
            btns.addView(ui.button("🔧 绑定到…", new OnClickListener() {
                public void onClick(View v) {
                    bindDialog(f);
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
                                    // 先删文件、删成功再解绑：以前是先解绑再删，
                                    // 文件被占用删不掉时，模型还在、配置却已经被清空，
                                    // 用户重启后看到「模型没了」却还能在目录里找到它。
                                    if (!f.delete()) {
                                        Toast.makeText(ctx, "删除失败（文件被占用？先卸载模型）", Toast.LENGTH_LONG).show();
                                    } else {
                                        unbind(f.getAbsolutePath());
                                    }
                                    rebuildModelList();
                                }
                            }).show();
                }
            }));
            card.addView(btns);
        }
    }

    /** 按文件名判断这是不是「不属于对话」的模型，是就回它该去的槽位键；真对话模型回 null。 */
    private String mediaSlotOf(String lower) {
        return Util.mediaSlotOf(lower);
    }

    /** 识别出的槽位 → 设置键。对话模型返回 null（那个走主模型分支，不能在这里绑）。 */
    private static String slotKeyOfSlot(int slot) {
        switch (slot) {
            case ModelDetect.VISION: return Prefs.K_MMPROJ;
            case ModelDetect.AUDIO_PROJ: return Prefs.K_AUDIO_MMPROJ;
            case ModelDetect.ASR: return Prefs.K_ASR_MODEL;
            case ModelDetect.EMB: return Prefs.K_EMBED_MODEL;
            case ModelDetect.SD: return "image_local_model";
            case ModelDetect.MUSIC: return "music_local_model";
            case ModelDetect.OCR: return Prefs.K_OCR_MODEL;
            case ModelDetect.OCR_PROJ: return Prefs.K_OCR_MMPROJ;
            default: return null;
        }
    }

    private String slotName(String key) {
        return Util.mediaSlotLabel(key);
    }

    /** 把文件绑到它该去的槽位：投影器、语音转写、向量、出图、音乐、四个子模型角色。 */
    private void bindDialog(final File f) {
        final String[] labels = {
                "主模型（对话 / 写代码 / 看图）",
                "翻译模型（输入框「译」专用，不顶替主模型）",
                "视觉投影器 mmproj（配主模型用）",
                "音频投影器 mmproj（Omni 直接听声音）",
                "语音转写 whisper（.bin）",
                "向量模型（记忆 / 知识库检索）",
                "出图模型（stable-diffusion / SDXL / Z-Image 主干）",
                "出图文本编码器（Z-Image 用 Qwen3-4B）",
                "出图 VAE（Z-Image 的 ae.safetensors）",
                "音乐模型（Stable Audio 3 / MusicGen / ACE-Step / YuE2 / MiniMax-Music3 / HeartMuLa）",
                "识别模型 OCR（PaddleOCR-VL 这一族，不聊天、只认字）",
                "OCR 投影器 mmproj（必须和上一项同仓库成对，不能拿主模型的顶）",
                "子模型 · 读页 reader",
                "子模型 · 写码 coder",
                "子模型 · 看图 vision",
                "子模型 · 计划 planner"
        };
        final String[] keys = {
                Prefs.K_MODEL_PATH, Prefs.K_TRANSLATE_MODEL, Prefs.K_MMPROJ, Prefs.K_AUDIO_MMPROJ,
                Prefs.K_ASR_MODEL, Prefs.K_EMBED_MODEL, "image_local_model", "image_local_llm",
                "image_local_vae", "music_local_model",
                Prefs.K_OCR_MODEL, Prefs.K_OCR_MMPROJ,
                "sub_reader_path", "sub_coder_path", "sub_vision_path", "sub_planner_path"
        };
        new android.app.AlertDialog.Builder(ctx)
                .setTitle("把「" + f.getName() + "」绑到哪个槽位")
                .setItems(labels, new android.content.DialogInterface.OnClickListener() {
                    public void onClick(android.content.DialogInterface d, int which) {
                        String key = keys[which];
                        prefs.setStr(key, f.getAbsolutePath());
                        // 单项打开对应开关，否则绑了路径但功能还是关的，用户会以为没生效
                        if (Prefs.K_MMPROJ.equals(key)) prefs.setB(Prefs.K_VISION, true);
                        if (Prefs.K_AUDIO_MMPROJ.equals(key)) prefs.setB(Prefs.K_AUDIO_NATIVE, true);
                        if (Prefs.K_ASR_MODEL.equals(key)) prefs.setB(Prefs.K_ASR_ON, true);
                        if (Prefs.K_OCR_MODEL.equals(key) || Prefs.K_OCR_MMPROJ.equals(key)) {
                            prefs.setB(Prefs.K_OCR_ON, true);
                        }
                        if (Prefs.K_EMBED_MODEL.equals(key)) com.codeagent.local.Embed.release();
                        Toast.makeText(ctx, "已绑到「" + labels[which] + "」：" + f.getName(),
                                Toast.LENGTH_LONG).show();
                        rebuildModelList();
                        refreshModelCheck();
                        if (host != null && Prefs.K_MODEL_PATH.equals(key)) host.unloadModel();
                    }
                })
                .setNegativeButton("取消", null)
                .show();
    }

    /** 删除前把引用这个文件的所有配置清掉，避免启动时加载一个不存在的路径。 */
    private java.io.File firstMmproj() {
        java.io.File dir = new java.io.File(prefs.modelPath()).getParentFile();
        if (dir == null) return null;
        // 按主模型的族名+规模配对，别在目录里随便抓第一个（多档共存时会挂错投影器）
        String hit = Prefs.scanMmproj(dir, false, prefs.modelPath());
        if (hit.length() > 0) return new java.io.File(hit);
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
        if (absPath.equals(prefs.embedModel())) prefs.setStr(Prefs.K_EMBED_MODEL, "");
        if (absPath.equals(prefs.translateModel())) prefs.setStr(Prefs.K_TRANSLATE_MODEL, "");
        String[] media = {"image_local_model", "image_local_llm", "image_local_vae", "music_local_model",
                Prefs.K_OCR_MODEL, Prefs.K_OCR_MMPROJ};
        for (String k : media) {
            if (absPath.equals(prefs.str(k, ""))) prefs.setStr(k, "");
        }
        String[] roles = {"reader", "coder", "vision", "planner"};
        for (String r : roles) {
            String k = Prefs.subKey(r);
            if (absPath.equals(prefs.str(k, ""))) prefs.setStr(k, "");
        }
    }

    /** 模型文件有增删后刷新列表（导入 gguf 完成时由 Activity 调用）。 */
    public void refreshModels() {
        rebuildModelList();
    }
}
