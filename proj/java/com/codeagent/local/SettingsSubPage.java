package com.codeagent.local;

import android.app.AlertDialog;
import android.content.Context;
import android.text.InputType;
import android.view.View;
import android.view.View.OnClickListener;
import android.widget.CheckBox;
import android.widget.EditText;
import android.widget.LinearLayout;
import android.widget.TextView;
import android.widget.Toast;

import java.io.File;

/**
 * 设置 · 子智能体池页。
 * 四个角色（reader / coder / vision / planner）各自可挑一个 gguf 或从系统选择器导入，
 * 另带子模型上下文长度与视频抽帧上限。子模型只在需要时临时加载，跑完立刻卸载。
 */
public class SettingsSubPage {

    /** 页面只需要「导入某个角色的 gguf」和「保存完成通知」两项能力。 */
    public interface Host {
        void pickSubModel(String role);

        void onSaved();
    }

    private final Context ctx;
    private final UiKit ui;
    private final Prefs prefs;
    private final Host host;

    private CheckBox subCb;
    private EditText subReaderEt, subCoderEt, subVisionEt, subPlannerEt, subCtxEt;
    /** vision 角色专用的投影器路径（omni 类多模态模型不挂投影器就看不到图）。 */
    private EditText subVisionProjEt;
    private TextView subMemHint;
    private TextView subStateView;

    public SettingsSubPage(Context ctx, UiKit ui, Prefs prefs, Host host) {
        this.ctx = ctx;
        this.ui = ui;
        this.prefs = prefs;
        this.host = host;
    }

    private TextView saveButton() {
        return ui.saveButton(new Runnable() {
            public void run() {
                save();
                host.onSaved();
            }
        });
    }

    private static String raw(EditText et) {
        return et.getText().toString().trim();
    }

    /** 把这一页的输入写回设置；界面没建过就一个都不写，避免空值覆盖用户原配置。 */
    public void save() {
        if (subCb != null) prefs.setB(Prefs.K_SUBAGENT_ON, subCb.isChecked());
        if (subReaderEt != null) prefs.setStr(Prefs.K_SUB_READER_PATH, subReaderEt.getText().toString().trim());
        if (subCoderEt != null) prefs.setStr(Prefs.K_SUB_CODER_PATH, subCoderEt.getText().toString().trim());
        if (subVisionEt != null) prefs.setStr(Prefs.K_SUB_VISION_PATH, subVisionEt.getText().toString().trim());
        if (subPlannerEt != null) prefs.setStr(Prefs.K_SUB_PLANNER_PATH, subPlannerEt.getText().toString().trim());
        if (subVisionProjEt != null) prefs.setStr(Prefs.K_SUB_VISION_MMPROJ_PATH, subVisionProjEt.getText().toString().trim());
        if (subCtxEt != null) prefs.setI(Prefs.K_SUB_CTX, SettingRule.in(raw(subCtxEt), 4096, 512, Integer.MAX_VALUE));
    }
    public LinearLayout build() {
        LinearLayout body = ui.newBody();
        body.addView(ui.groupLabel("子智能体池"));
        body.addView(ui.hint("主模型常驻。子模型只在需要时按角色临时加载，跑完立即卸载；"
                + "能不能挂上去由「模型体积 + KV 估算 vs 当前可用内存」当场算，不写死档位。"));

        subCb = ui.check("启用子智能体池", prefs.b(Prefs.K_SUBAGENT_ON, false));
        body.addView(subCb);

        subStateView = ui.hint("");
        body.addView(subStateView);
        body.addView(ui.button("一键挂载：把本机已有的子模型挂到空角色", new OnClickListener() {
            @Override
            public void onClick(View v) {
                autoMount();
            }
        }));
        body.addView(ui.hint("文件从哪来：设置 →「模型文件管理」里下载或导入，推荐搭配卡会告诉你缺哪个；"
                + "这里只管把它挂到哪个角色上。"));

        subReaderEt = ui.fieldGroup(body, "reader · 读网页/长材料（留空=未配置）",
                prefs.str(Prefs.K_SUB_READER_PATH, ""), InputType.TYPE_CLASS_TEXT);
        rolePickers(body, subReaderEt, "reader");
        subCoderEt = ui.fieldGroup(body, "coder · 写码/改码",
                prefs.str(Prefs.K_SUB_CODER_PATH, ""), InputType.TYPE_CLASS_TEXT);
        rolePickers(body, subCoderEt, "coder");
        subVisionEt = ui.fieldGroup(body, "vision · 看视频帧/看图",
                prefs.str(Prefs.K_SUB_VISION_PATH, ""), InputType.TYPE_CLASS_TEXT);
        rolePickers(body, subVisionEt, "vision");
        subVisionProjEt = ui.fieldGroup(body,
                "vision · 视觉/音频投影器（omni 类多模态模型必须配，如 mmproj-LFM3-Omni-2B）",
                prefs.str(Prefs.K_SUB_VISION_MMPROJ_PATH, ""), InputType.TYPE_CLASS_TEXT);
        LinearLayout projRow = new LinearLayout(ctx);
        projRow.setOrientation(LinearLayout.HORIZONTAL);
        projRow.setPadding(Util.dp(ctx, 4), Util.dp(ctx, 2), Util.dp(ctx, 4), Util.dp(ctx, 8));
        projRow.addView(ui.pill("📁 选 mmproj", new OnClickListener() {
            @Override
            public void onClick(View v) {
                listMmprojFor(subVisionProjEt);
            }
        }), new LinearLayout.LayoutParams(0, LinearLayout.LayoutParams.WRAP_CONTENT, 1f));
        body.addView(projRow);
        subPlannerEt = ui.fieldGroup(body, "planner · 研究计划/汇总",
                prefs.str(Prefs.K_SUB_PLANNER_PATH, ""), InputType.TYPE_CLASS_TEXT);
        rolePickers(body, subPlannerEt, "planner");
        subCtxEt = ui.fieldGroup(body, "子模型上下文（token，越大越吃内存）",
                String.valueOf(prefs.i(Prefs.K_SUB_CTX, 4096)), InputType.TYPE_CLASS_NUMBER);

        DeviceProfile dp = new DeviceProfile(ctx);
        subMemHint = ui.hint("当前可用 " + dp.availMb + " MB / 共 " + dp.totalMb + " MB · " + dp.cores + " 核。"
                + "按这个余量，能挂的子模型上限约 "
                + Math.max(0, dp.availMb - 500) + " MB（含 KV）。");
        body.addView(subMemHint);

        body.addView(ui.hint("视频理解（每次抽多少帧、怎么跑）已挪到「模型与推理 → 视频理解」："
                + "那条线吃的是主模型 / vision 子模型的看图能力，和这里给角色挑模型是两件事。"));

        body.addView(saveButton());
        refreshSubState();
        return body;
    }

    /** 顶部状态：几个角色真配上了、配的文件还在不在。 */
    private void refreshSubState() {
        if (subStateView == null) return;
        int on = 0, gone = 0;
        StringBuilder lack = new StringBuilder();
        for (String r : ModelPool.ROLES) {
            String p = prefs.str(Prefs.subKey(r), "");
            if (p == null || p.trim().length() == 0) {
                if (lack.length() > 0) lack.append("、");
                lack.append(r);
                continue;
            }
            if (!new File(p).isFile()) {
                gone++;
                continue;
            }
            on++;
        }
        StringBuilder sb = new StringBuilder();
        sb.append("角色配置：").append(on).append("/").append(ModelPool.ROLES.length).append(" 已配");
        if (lack.length() > 0) sb.append(" · 空着：").append(lack);
        if (gone > 0) sb.append(" · ").append(gone).append(" 个指向的文件已不在，会当成没配");
        String vp = prefs.str(Prefs.K_SUB_VISION_PATH, "");
        if (vp != null && vp.trim().length() > 0 && new File(vp.trim()).isFile()) {
            String pr = prefs.str(Prefs.K_SUB_VISION_MMPROJ_PATH, "");
            String vn = new File(vp.trim()).getName().toLowerCase(java.util.Locale.US);
            boolean needsProj = vn.contains("omni") || vn.contains("lfm") || vn.contains("vision")
                    || vn.contains("-vl");
            if (needsProj && (pr == null || pr.trim().length() == 0 || !new File(pr.trim()).isFile())) {
                sb.append("\nvision 还没配投影器：多模态模型不挂投影器看不到图，点下面的「选 mmproj」补上");
            }
        }
        if (!prefs.b(Prefs.K_SUBAGENT_ON, false)) sb.append("\n开关关着，配了也不会派活");
        subStateView.setText(sb.toString());
    }

    /**
     * 角色 -> 输入框的唯一映射。
     * 以前这个三元链在自动挂载里写死了一份、顶部状态里又写死一份，加角色时两处都得记得改，
     * 漏一处就是把 A 角色的路径填进 B 角色的框里，界面上还看不出来。现在只留这一处；
     * 新加的角色没有对应输入框时返回 null，调用方跳过并写日志，不会静默错位。
     */
    private EditText etFor(String role) {
        if ("reader".equals(role)) return subReaderEt;
        if ("coder".equals(role)) return subCoderEt;
        if ("vision".equals(role)) return subVisionEt;
        if ("planner".equals(role)) return subPlannerEt;
        App.append("debug_pipeline.txt", "[子模型] 角色 " + role + " 没有对应输入框，本次跳过界面回填");
        return null;
    }

    /** 把 models 目录里现成的小模型挂到还空着的角色上，省得补完文件还得一个个手填。 */
    private void autoMount() {
        StringBuilder done = new StringBuilder();
        // vision 先单独处理：它不仅要模型，还要配套投影器，随便挂个纯文本模型等于白配
        String vp = prefs.str(Prefs.K_SUB_VISION_PATH, "");
        boolean visionEmpty = vp == null || vp.trim().length() == 0 || !new File(vp.trim()).isFile();
        if (visionEmpty) {
            File[] pair = pickVisionPair();
            if (pair != null) {
                prefs.setStr(Prefs.K_SUB_VISION_PATH, pair[0].getAbsolutePath());
                prefs.setStr(Prefs.K_SUB_VISION_MMPROJ_PATH, pair[1].getAbsolutePath());
                if (subVisionEt != null) subVisionEt.setText(pair[0].getAbsolutePath());
                if (subVisionProjEt != null) subVisionProjEt.setText(pair[1].getAbsolutePath());
                done.append("vision（").append(pair[0].getName()).append(" + ")
                        .append(pair[1].getName()).append("）");
            }
        }
        File cand = pickCandidate();
        for (String r : ModelPool.ROLES) {
            if ("vision".equals(r) && done.length() > 0) continue;   // 上面已经配好了
            String cur = prefs.str(Prefs.subKey(r), "");
            if (cur != null && cur.trim().length() > 0 && new File(cur).isFile()) continue;   // 已经能用，不动
            if (cand == null) continue;
            prefs.setStr(Prefs.subKey(r), cand.getAbsolutePath());
            EditText e = etFor(r);
            if (e != null) e.setText(cand.getAbsolutePath());
            if (done.length() > 0) done.append("、");
            done.append(r);
        }
        if (done.length() == 0) {
            Toast.makeText(ctx, cand == null
                            ? "两个模型目录里没有可当子模型的小 gguf（1.5G 以内）；去「模型文件管理」下载或导入一个"
                            : "四个角色都已经挂上了能用的文件，没动它们",
                    Toast.LENGTH_LONG).show();
        } else {
            Toast.makeText(ctx, "已挂上：" + done, Toast.LENGTH_LONG).show();
        }
        refreshSubState();
    }

    /**
     * 给 vision 角色找一套「多模态模型 + 它的 mmproj」。
     * 手机上 omni 类模型的投影器名字都带 omni，和普通视觉投影器扫描规则不兼容，
     * 所以这里按「同目录 + 同族关键词」自己配一对，而不是只挑模型。
     */
    private File[] pickVisionPair() {
        java.util.List<File> models = new java.util.ArrayList<File>();
        for (File dir : ModelDir.all(ctx)) {
            File[] fs = dir.listFiles();
            if (fs == null) continue;
            for (File f : fs) {
                String n = f.getName().toLowerCase(java.util.Locale.US);
                if (!f.isFile() || !n.endsWith(".gguf") || n.contains("mmproj")) continue;
                if (f.length() > 3L * 1024 * 1024 * 1024) continue;   // 太大挂不上，别把主模型当子模型
                if (!(n.contains("omni") || n.contains("lfm") || n.contains("vision") || n.contains("-vl")))
                    continue;
                models.add(f);
            }
        }
        java.util.Collections.sort(models, new java.util.Comparator<File>() {
            public int compare(File x, File y) {
                return Long.compare(x.length(), y.length());   // 小的优先，省内存
            }
        });
        for (File m : models) {
            File dir = m.getParentFile();
            if (dir == null) continue;
            String mn = m.getName().toLowerCase(java.util.Locale.US);
            String key = mn.contains("lfm") ? "lfm"
                    : (mn.contains("omni") ? "omni" : (mn.contains("minicpm") ? "minicpm" : ""));
            File[] fs = dir.listFiles();
            if (fs == null) continue;
            File bestProj = null;
            for (File p : fs) {
                String pn = p.getName().toLowerCase(java.util.Locale.US);
                if (!p.isFile() || !pn.endsWith(".gguf") || !pn.contains("mmproj")) continue;
                if (key.length() > 0 && !pn.contains(key)) continue;
                if (bestProj == null || p.length() > bestProj.length()) bestProj = p;
            }
            if (bestProj != null) return new File[]{m, bestProj};
        }
        return null;
    }

    /** 挑一个能当子模型的文件：够小、是真 gguf、不是投影器/向量/转写模型。 */
    private File pickCandidate() {
        File best = null;
        long cap = 1600L * 1024 * 1024;
        // 两个目录都找：下载文件夹（新位置）和旧的私有目录，免得换目录后老模型挂不上
        for (File dir : ModelDir.all(ctx)) {
            File[] fs = dir.listFiles();
            if (fs == null) continue;
            for (File f : fs) {
                String n = f.getName().toLowerCase(java.util.Locale.US);
                if (!f.isFile() || !n.endsWith(".gguf")) continue;
                if (n.contains("mmproj") || n.contains("embed") || n.contains("bge")
                        || n.contains("gte") || n.contains("m3e") || n.contains("text2vec")
                        || n.contains("whisper")) continue;
                long sz = f.length();
                if (sz < 200L * 1024 * 1024 || sz > cap) continue;   // 太小是残包，太大挂不上
                if (best == null || sz > best.length()) best = f;     // 取最大的那个：能力通常更强
            }
        }
        return best;
    }

    /** 每个角色都给两条路：从 models 目录挑已有 gguf，或直接从系统文件选择器导入。 */
    private void rolePickers(LinearLayout body, final EditText et, final String role) {
        LinearLayout row = new LinearLayout(ctx);
        row.setOrientation(LinearLayout.HORIZONTAL);
        row.setPadding(Util.dp(ctx, 4), Util.dp(ctx, 2), Util.dp(ctx, 4), Util.dp(ctx, 8));
        TextView a = ui.pill("📁 models 里选", new OnClickListener() {
            @Override
            public void onClick(View v) {
                listModelsFor(et, role);
            }
        });
        TextView b = ui.pill("📂 导入 gguf", new OnClickListener() {
            @Override
            public void onClick(View v) {
                host.pickSubModel(role);
            }
        });
        LinearLayout.LayoutParams lp = new LinearLayout.LayoutParams(
                0, LinearLayout.LayoutParams.WRAP_CONTENT, 1f);
        lp.rightMargin = Util.dp(ctx, 8);
        row.addView(a, lp);
        row.addView(b, new LinearLayout.LayoutParams(0, LinearLayout.LayoutParams.WRAP_CONTENT, 1f));
        body.addView(row);
    }

    /** vision 角色的投影器选择：只列 mmproj 文件，脚本/日志别混进来。 */
    private void listMmprojFor(final EditText et) {
        final java.util.List<File> list = new java.util.ArrayList<File>();
        for (File d : ModelDir.all(ctx)) {
            File[] fs = d.listFiles();
            if (fs == null) continue;
            for (File f : fs) {
                String n = f.getName().toLowerCase(java.util.Locale.US);
                if (!f.isFile() || !n.endsWith(".gguf") || !n.contains("mmproj")) continue;
                list.add(f);
            }
        }
        java.util.Collections.sort(list, new java.util.Comparator<File>() {
            public int compare(File x, File y) {
                return x.getName().compareToIgnoreCase(y.getName());
            }
        });
        if (list.isEmpty()) {
            Toast.makeText(ctx, "两个模型目录里都没有 mmproj 文件", Toast.LENGTH_LONG).show();
            return;
        }
        String[] items = new String[list.size()];
        for (int i = 0; i < list.size(); i++) {
            items[i] = list.get(i).getName() + "  ·  " + Util.humanSize(list.get(i).length());
        }
        new AlertDialog.Builder(ctx)
                .setTitle("给 vision 选投影器")
                .setItems(items, new android.content.DialogInterface.OnClickListener() {
                    @Override
                    public void onClick(android.content.DialogInterface d, int which) {
                        String p = list.get(which).getAbsolutePath();
                        if (et != null) et.setText(p);
                        prefs.setStr(Prefs.K_SUB_VISION_MMPROJ_PATH, p);
                        Toast.makeText(ctx, "vision 投影器：" + list.get(which).getName(),
                                Toast.LENGTH_SHORT).show();
                    }
                })
                .setNegativeButton("取消", null)
                .show();
    }

    private void listModelsFor(final EditText et, final String role) {
        final java.util.List<File> list = new java.util.ArrayList<File>();
        for (File dir : ModelDir.all(ctx)) {
            File[] fs = dir.listFiles();
            if (fs == null) continue;
            for (File f : fs) {
                String n = f.getName().toLowerCase(java.util.Locale.US);
                // 角色只吃「语言/视觉主权重」：投影器、向量模型、whisper 都不是子智能体
                if (!f.isFile() || !n.endsWith(".gguf")) continue;
                if (n.contains("mmproj") || n.contains("embed") || n.contains("bge")
                        || n.contains("gte") || n.contains("m3e") || n.contains("text2vec")
                        || n.contains("whisper")) continue;
                list.add(f);
            }
        }
        java.util.Collections.sort(list, new java.util.Comparator<File>() {
            public int compare(File x, File y) {
                return x.getName().compareToIgnoreCase(y.getName());
            }
        });
        if (list.isEmpty()) {
            Toast.makeText(ctx, "models 目录里还没有 gguf，先用「导入 gguf」挑一个", Toast.LENGTH_LONG).show();
            return;
        }
        String[] items = new String[list.size()];
        for (int i = 0; i < list.size(); i++) {
            File f = list.get(i);
            items[i] = f.getName() + "  ·  " + Util.humanSize(f.length());
        }
        new AlertDialog.Builder(ctx)
                .setTitle("给 " + role + " 选模型")
                .setItems(items, new android.content.DialogInterface.OnClickListener() {
                    @Override
                    public void onClick(android.content.DialogInterface d, int which) {
                        String p = list.get(which).getAbsolutePath();
                        et.setText(p);
                        prefs.setStr(Prefs.subKey(role), p);
                        Toast.makeText(ctx, role + " 已设为 " + list.get(which).getName(), Toast.LENGTH_SHORT).show();
                    }
                })
                .setNegativeButton("取消", null)
                .show();
    }

    /** 导入完成后由 Activity 回填，用户能立刻看到新路径。 */
    public void setSubPath(String role, String path) {
        EditText et = "reader".equals(role) ? subReaderEt
                : "coder".equals(role) ? subCoderEt
                : "vision".equals(role) ? subVisionEt : subPlannerEt;
        if (et != null) et.setText(path);
    }
}
