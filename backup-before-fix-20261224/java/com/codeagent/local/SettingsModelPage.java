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
 * 设置 · 模型与推理页。
 * 本地模型与云端接口二选一、主模型与视觉投影器选择、上下文/线程/采样参数、
 * 种子与生成超时、空闲卸载，以及换模型后按设备回填推荐值。
 */
public class SettingsModelPage {

    /** 页面要的宿主能力：选文件、下模型、卸载、保存完成。 */
    public interface Host {
        void pickGgufFile();

        void pickMmprojFile();

        void downloadModel(String url, String fileName);

        void unloadModel();

        void onSaved();

        /** 模式切换后让首页卡片跟着变。 */
        void refreshHub();
    }

    private final Context ctx;
    private final UiKit ui;
    private final Prefs prefs;
    private final Host host;

    private TextView modelPathView;
    private TextView mmprojView;
    private CheckBox visionCb;
    private TextView modeLocal;
    private TextView modeRemote;
    private EditText ctxEt;
    private EditText threadsEt;
    private EditText tempEt;
    private EditText topPEt;
    private EditText repeatEt;
    private EditText seedEt;
    private EditText maxTokEt;
    private EditText genTimeoutEt;
    private EditText baseEt;
    private EditText keyEt;
    private EditText rmodelEt;
    private CheckBox noThinkCb;
    private CheckBox idleCb;
    private EditText idleMinEt;
    private EditText extraEt;

    public SettingsModelPage(Context ctx, UiKit ui, Prefs prefs, Host host) {
        this.ctx = ctx;
        this.ui = ui;
        this.prefs = prefs;
        this.host = host;
    }

    private static String raw(EditText et) {
        return et.getText().toString().trim();
    }

    private static String editStr(EditText et, String def) {
        if (et == null) return def;
        String s = et.getText().toString().trim();
        return s.length() == 0 ? def : s;
    }

    private static float parseFloat(EditText et, float def) {
        if (et == null) return def;
        try {
            String s = et.getText().toString().trim();
            return s.length() == 0 ? def : Float.parseFloat(s);
        } catch (Throwable t) {
            return def;
        }
    }

    private TextView saveButton() {
        return ui.saveButton(new Runnable() {
            public void run() {
                save();
                host.onSaved();
            }
        });
    }

    /** 只写这一页管的键；界面没建过就一个都不写。 */
    public void save() {
        prefs.setI(Prefs.K_CTX, SettingRule.in(raw(ctxEt), prefs.i(Prefs.K_CTX, Prefs.DEF_CTX), 512, Integer.MAX_VALUE));
        prefs.setI(Prefs.K_THREADS, SettingRule.in(raw(threadsEt), prefs.i(Prefs.K_THREADS, 4), 1, Integer.MAX_VALUE));
        prefs.setF(Prefs.K_TEMP, parseFloat(tempEt, prefs.f(Prefs.K_TEMP, 0.7f)));
        prefs.setF(Prefs.K_TOPP, parseFloat(topPEt, prefs.f(Prefs.K_TOPP, 0.9f)));
        prefs.setF(Prefs.K_REPEAT, parseFloat(repeatEt, prefs.f(Prefs.K_REPEAT, 1.1f)));
        prefs.setI(Prefs.K_MAXTOK, SettingRule.in(raw(maxTokEt), prefs.i(Prefs.K_MAXTOK, 768), 1, Integer.MAX_VALUE));
        // 种子：0 表示每次随机，其余按填的值固定；负数一律当 0。
        prefs.setI(Prefs.K_SEED, Math.max(0, SettingRule.in(raw(seedEt), prefs.i(Prefs.K_SEED, 42), 0, Integer.MAX_VALUE)));
        // 生成超时只认用户填的值：0 = 不限制，不在保存时偷偷加回上限。
        prefs.setI(Prefs.K_GEN_TIMEOUT, SettingRule.in(raw(genTimeoutEt), prefs.i(Prefs.K_GEN_TIMEOUT, 0), 0, Integer.MAX_VALUE));
        prefs.setStr(Prefs.K_BASE, editStr(baseEt, prefs.str(Prefs.K_BASE, "")));
        prefs.setStr(Prefs.K_KEY, editStr(keyEt, prefs.str(Prefs.K_KEY, "")));
        prefs.setStr(Prefs.K_RMODEL, editStr(rmodelEt, prefs.str(Prefs.K_RMODEL, "")));
        if (visionCb != null) prefs.setB(Prefs.K_VISION, visionCb.isChecked());
        if (noThinkCb != null) prefs.setB(Prefs.K_NO_THINK, noThinkCb.isChecked());
        if (extraEt != null) prefs.setStr(Prefs.K_EXTRA, extraEt.getText().toString());
        // 空闲卸载\n        if (idleCb != null) prefs.setB("idle_unload", idleCb.isChecked());
        if (idleMinEt != null) prefs.setI("idle_min", SettingRule.in(raw(idleMinEt), 5, 1, 120));
        // 子智能体池 / 视频线
    }

    /** 按设备推荐值回填三个框，不覆盖用户已保存的其它项。 */
    public void applyTuned(int ctxSize, int threads, int maxTokens) {
        if (ctxEt != null) ctxEt.setText(String.valueOf(ctxSize));
        if (threadsEt != null) threadsEt.setText(String.valueOf(threads));
        if (maxTokEt != null) maxTokEt.setText(String.valueOf(maxTokens));
    }

    /** 主模型与视觉状态变化后刷新本页那几行文字。 */
    public void refreshInfo() {
        if (modelPathView != null) {
            String mp = prefs.modelPath();
            if (mp == null || mp.length() == 0) {
                modelPathView.setText("未选择模型");
            } else {
                File f = new File(mp);
                modelPathView.setText(f.getName() + " · " + (f.exists() ? Util.humanSize(f.length()) : "文件不存在"));
            }
        }
        if (visionCb != null) visionCb.setChecked(prefs.visionOn());
        refreshMmproj();
    }

    /** 视觉投影器状态：路径、体积、是否和主模型同目录，都摆出来，省得加载失败还得猜。 */
    public void refreshMmproj() {
        if (mmprojView == null) return;
        // 视觉关着的时候只读不写：不能因为打开这一页就顺手把某个 mmproj 绑上，
        // 否则主模型换成文本模型后，设置里会一直挂着一个用不到（甚至系列不匹配）的投影器。
        if (!prefs.visionOn()) {
            String cur = prefs.str(Prefs.K_MMPROJ, "");
            if (cur.length() == 0) {
                mmprojView.setText("未绑定 · 视觉理解关着，不会加载投影器（需要看图时再勾选并选择 mmproj）");
            } else {
                File f = new File(cur);
                mmprojView.setText(f.getName() + " · " + (f.exists() ? Util.humanSize(f.length()) : "文件不存在")
                        + " · 已选择但视觉关着，不占用内存");
            }
            return;
        }
        String mp = prefs.mmprojPathAuto();
        if (mp == null || mp.length() == 0) {
            mmprojView.setText("没找到可用的 mmproj（models 目录里没有名字带 mmproj 且文件头是真 GGUF 的文件）");
            return;
        }
        File f = new File(mp);
        mmprojView.setText(f.getName() + " · "
                + (f.exists() ? Util.humanSize(f.length()) : "文件不存在（可能被清理了，请重新选择）"));
    }

    public void syncMode() {
        boolean local = prefs.isLocal();
        if (modeLocal != null) ui.stylePill(modeLocal, local);
        if (modeRemote != null) ui.stylePill(modeRemote, !local);
    }

    public LinearLayout build() {
        LinearLayout body = ui.newBody();
        body.addView(ui.groupLabel("推理模式"));
        LinearLayout modeRow = new LinearLayout(ctx);
        modeRow.setOrientation(LinearLayout.HORIZONTAL);
        modeLocal = ui.pill("本地 GGUF 模型", new OnClickListener() {
            @Override
            public void onClick(View v) {
                prefs.setStr(Prefs.K_MODE, "local");
                syncMode();
                host.refreshHub();
            }
        });
        modeRemote = ui.pill("云端 API", new OnClickListener() {
            @Override
            public void onClick(View v) {
                prefs.setStr(Prefs.K_MODE, "remote");
                syncMode();
                host.refreshHub();
            }
        });
        modeRow.addView(modeLocal);
        modeRow.addView(modeRemote);
        body.addView(modeRow);

        body.addView(ui.groupLabel("本地模型"));
        modelPathView = ui.hint("未选择模型");
        body.addView(modelPathView);
        LinearLayout modelBtns = new LinearLayout(ctx);
        modelBtns.setOrientation(LinearLayout.HORIZONTAL);
        modelBtns.addView(ui.button("选择 .gguf", new OnClickListener() {
            @Override
            public void onClick(View v) {
                host.pickGgufFile();
            }
        }));
        modelBtns.addView(ui.button("下载推荐", new OnClickListener() {
            @Override
            public void onClick(View v) {
                modelDialog();
            }
        }));
        modelBtns.addView(ui.button("卸载内存", new OnClickListener() {
            @Override
            public void onClick(View v) {
                host.unloadModel();
            }
        }));
        body.addView(modelBtns);
        body.addView(ui.hint("小屏机建议 1.5B / Q4_K_M（约 1GB）；16G 机型可上 3B～4B；"
                + "换 32G 机型可上 9B，上下文也会跟着自动放大。"));

        body.addView(ui.groupLabel("图片理解（本地视觉）"));
        visionCb = ui.check("启用图片理解（需要配套 mmproj 文件）", prefs.visionOn());
        body.addView(visionCb);
        mmprojView = ui.hint("未选择 mmproj（视觉投影器）");
        body.addView(mmprojView);
        LinearLayout mmRow = new LinearLayout(ctx);
        mmRow.setOrientation(LinearLayout.HORIZONTAL);
        mmRow.addView(ui.button("选择 mmproj", new OnClickListener() {
            @Override
            public void onClick(View v) {
                host.pickMmprojFile();
            }
        }));
        mmRow.addView(ui.button("清除", new OnClickListener() {
            @Override
            public void onClick(View v) {
                prefs.setStr(Prefs.K_MMPROJ, "");
                refreshMmproj();
                Toast.makeText(ctx, "已清除 mmproj", Toast.LENGTH_SHORT).show();
            }
        }));
        body.addView(mmRow);
        body.addView(ui.hint("mmproj 必须和主模型同架构（Qwen2.5-VL 配 Qwen2.5-VL 的 mmproj）。"
                + "3B 视觉模型 + 投影器约占 2.7G 内存，8G 可用机建议上下文不超过 8192。"));

        body.addView(ui.groupLabel("生成参数"));
        ctxEt = ui.fieldGroup(body, "上下文长度 n_ctx", String.valueOf(prefs.i(Prefs.K_CTX, Prefs.DEF_CTX)),
                InputType.TYPE_CLASS_NUMBER);
        threadsEt = ui.fieldGroup(body, "线程数", String.valueOf(prefs.i(Prefs.K_THREADS, 4)),
                InputType.TYPE_CLASS_NUMBER);
        tempEt = ui.fieldGroup(body, "温度 temperature", String.valueOf(prefs.f(Prefs.K_TEMP, 0.7f)),
                InputType.TYPE_CLASS_NUMBER | InputType.TYPE_NUMBER_FLAG_DECIMAL);
        topPEt = ui.fieldGroup(body, "top_p", String.valueOf(prefs.f(Prefs.K_TOPP, 0.9f)),
                InputType.TYPE_CLASS_NUMBER | InputType.TYPE_NUMBER_FLAG_DECIMAL);
        repeatEt = ui.fieldGroup(body, "重复惩罚 repeat_penalty", String.valueOf(prefs.f(Prefs.K_REPEAT, 1.1f)),
                InputType.TYPE_CLASS_NUMBER | InputType.TYPE_NUMBER_FLAG_DECIMAL);
        maxTokEt = ui.fieldGroup(body, "单步最大输出 tokens", String.valueOf(prefs.i(Prefs.K_MAXTOK, 768)),
                InputType.TYPE_CLASS_NUMBER);
        seedEt = ui.fieldGroup(body, "随机种子（0 = 每次随机；固定值 = 同问题结果可复现）",
                String.valueOf(prefs.i(Prefs.K_SEED, 42)), InputType.TYPE_CLASS_NUMBER);
        genTimeoutEt = ui.fieldGroup(body, "生成超时毫秒（0 = 不限制，只能手动停止）",
                String.valueOf(prefs.i(Prefs.K_GEN_TIMEOUT, 0)), InputType.TYPE_CLASS_NUMBER);
        noThinkCb = ui.check("关闭 Qwen3 思考模式（更快、省 token）", prefs.noThink());
        body.addView(noThinkCb);
        extraEt = ui.fieldGroup(body, "附加系统提示（可选）", prefs.str(Prefs.K_EXTRA, ""),
                InputType.TYPE_CLASS_TEXT | InputType.TYPE_TEXT_FLAG_MULTI_LINE);
        extraEt.setMinLines(2);

        body.addView(ui.groupLabel("内存策略"));
        idleCb = ui.check("空闲自动卸载模型（下次提问自动重载）", prefs.b("idle_unload", true));
        body.addView(idleCb);
        idleMinEt = ui.fieldGroup(body, "空闲多少分钟后卸载（1–60）",
                String.valueOf(prefs.i("idle_min", 5)), InputType.TYPE_CLASS_NUMBER);
        body.addView(ui.hint("8G 可用内存的机器建议开着：模型和 KV 缓存常驻会一直占 2～3G，"
                + "挂后台久了容易被系统杀掉；卸载后下一轮要重新加载（3B 模型约 3～8 秒）。"));

        body.addView(ui.groupLabel("云端 API（可选）"));
        baseEt = ui.fieldGroup(body, "Base URL", prefs.str(Prefs.K_BASE, "https://api.deepseek.com/v1"),
                InputType.TYPE_CLASS_TEXT | InputType.TYPE_TEXT_VARIATION_URI);
        keyEt = ui.fieldGroup(body, "API Key", prefs.str(Prefs.K_KEY, ""), InputType.TYPE_CLASS_TEXT);
        rmodelEt = ui.fieldGroup(body, "模型名", prefs.str(Prefs.K_RMODEL, "deepseek-chat"),
                InputType.TYPE_CLASS_TEXT);
        body.addView(saveButton());
        return body;
    }

    private void modelDialog() {
        final String[] labels = ModelCatalog.labels();
        new AlertDialog.Builder(ctx)
                .setTitle("下载 GGUF 模型")
                .setItems(labels, new android.content.DialogInterface.OnClickListener() {
                    @Override
                    public void onClick(android.content.DialogInterface d, int which) {
                        if (which == labels.length - 1) {
                            customUrlDialog();
                            return;
                        }
                        if (host != null) host.downloadModel(ModelCatalog.url(which), ModelCatalog.file(which));
                    }
                })
                .setNegativeButton("取消", null)
                .show();
    }

    private void customUrlDialog() {
        final EditText et = new EditText(ctx);
        et.setHint("https://.../model.gguf");
        et.setTextColor(ctx.getResources().getColor(R.color.text));
        et.setHintTextColor(ctx.getResources().getColor(R.color.sub));
        et.setSingleLine(true);
        new AlertDialog.Builder(ctx)
                .setTitle("模型下载地址")
                .setView(et)
                .setPositiveButton("下载", new android.content.DialogInterface.OnClickListener() {
                    @Override
                    public void onClick(android.content.DialogInterface d, int w) {
                        String u = et.getText().toString().trim();
                        if (u.length() == 0) return;
                        String name = u.substring(u.lastIndexOf('/') + 1);
                        if (!name.endsWith(".gguf")) name = "model.gguf";
                        if (host != null) host.downloadModel(u, name);
                    }
                })
                .setNegativeButton("取消", null)
                .show();
    }
}
