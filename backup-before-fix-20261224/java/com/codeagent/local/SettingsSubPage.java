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
    private EditText subReaderEt, subCoderEt, subVisionEt, subPlannerEt, subCtxEt, vidFramesEt;
    private TextView subMemHint;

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
        if (subCb != null) prefs.setB("subagent_on", subCb.isChecked());
        if (subReaderEt != null) prefs.setStr("sub_reader_path", subReaderEt.getText().toString().trim());
        if (subCoderEt != null) prefs.setStr("sub_coder_path", subCoderEt.getText().toString().trim());
        if (subVisionEt != null) prefs.setStr("sub_vision_path", subVisionEt.getText().toString().trim());
        if (subPlannerEt != null) prefs.setStr("sub_planner_path", subPlannerEt.getText().toString().trim());
        if (subCtxEt != null) prefs.setI("sub_ctx", SettingRule.in(raw(subCtxEt), 4096, 512, Integer.MAX_VALUE));
        if (vidFramesEt != null) prefs.setI("vid_frames", SettingRule.in(raw(vidFramesEt), 0, 0, 24));
    }
    public LinearLayout build() {
        LinearLayout body = ui.newBody();
        body.addView(ui.groupLabel("子智能体池"));
        body.addView(ui.hint("主模型常驻。子模型只在需要时按角色临时加载，跑完立即卸载；"
                + "能不能挂上去由「模型体积 + KV 估算 vs 当前可用内存」当场算，不写死档位。"));

        subCb = ui.check("启用子智能体池", prefs.b("subagent_on", false));
        body.addView(subCb);

        subReaderEt = ui.fieldGroup(body, "reader · 读网页/长材料（留空=未配置）",
                prefs.str("sub_reader_path", ""), InputType.TYPE_CLASS_TEXT);
        rolePickers(body, subReaderEt, "reader");
        subCoderEt = ui.fieldGroup(body, "coder · 写码/改码",
                prefs.str("sub_coder_path", ""), InputType.TYPE_CLASS_TEXT);
        rolePickers(body, subCoderEt, "coder");
        subVisionEt = ui.fieldGroup(body, "vision · 看视频帧/看图",
                prefs.str("sub_vision_path", ""), InputType.TYPE_CLASS_TEXT);
        rolePickers(body, subVisionEt, "vision");
        subPlannerEt = ui.fieldGroup(body, "planner · 研究计划/汇总",
                prefs.str("sub_planner_path", ""), InputType.TYPE_CLASS_TEXT);
        rolePickers(body, subPlannerEt, "planner");
        subCtxEt = ui.fieldGroup(body, "子模型上下文（token，越大越吃内存）",
                String.valueOf(prefs.i("sub_ctx", 4096)), InputType.TYPE_CLASS_NUMBER);

        DeviceProfile dp = new DeviceProfile(ctx);
        subMemHint = ui.hint("当前可用 " + dp.availMb + " MB / 共 " + dp.totalMb + " MB · " + dp.cores + " 核。"
                + "按这个余量，能挂的子模型上限约 "
                + Math.max(0, dp.availMb - 500) + " MB（含 KV）。");
        body.addView(subMemHint);

        body.addView(ui.groupLabel("视频线（本地）"));
        body.addView(ui.hint("流程：读时长/分辨率 → 按时间轴抽帧 → 视觉模型逐帧描述 + 音轨 → whisper 转写。"
                + "全程不依赖 ffmpeg，不用联网。"));
        vidFramesEt = ui.fieldGroup(body, "每次最多抽帧（0 = 按时长和可用内存自动）",
                String.valueOf(prefs.i("vid_frames", 0)), InputType.TYPE_CLASS_NUMBER);
        body.addView(ui.hint("用法：对话里发「vid /sdcard/xxx.mp4」，或设置里跑一次自检。"
                + "结果同时写进 files/debug_video.txt，手机上可直接翻。"));

        body.addView(saveButton());
        return body;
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

    private void listModelsFor(final EditText et, final String role) {
        final File dir = new File(ctx.getFilesDir(), "models");
        File[] fs = dir.listFiles();
        final java.util.List<File> list = new java.util.ArrayList<File>();
        if (fs != null) {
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
                        prefs.setStr("sub_" + role + "_path", p);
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
