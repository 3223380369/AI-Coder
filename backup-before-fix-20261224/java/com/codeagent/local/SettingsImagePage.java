package com.codeagent.local;

import android.app.AlertDialog;
import android.content.Context;
import android.text.InputType;
import android.view.View;
import android.view.View.OnClickListener;
import android.widget.CheckBox;
import java.io.File;
import android.widget.EditText;
import android.widget.LinearLayout;
import android.widget.RadioButton;
import android.widget.RadioGroup;
import android.widget.TextView;
import android.widget.Toast;

/**
 * 设置 · 出图页。
 * 引擎选择（自动 / 本地 / 在线）、尺寸、在线接口模板与令牌、
 * 本地扩散模型的模型/VAE/步数/线程/采样器/负面词/超时，外加一条「试一张」链路。
 */
public class SettingsImagePage {

    /** 只需要「保存完通知主界面」这一项。 */
    public interface Host {
        void onSaved();
    }

    private final Context ctx;
    private final UiKit ui;
    private final Prefs prefs;
    private final Host host;

    private CheckBox imageCb;
    private CheckBox renderToolCb;
    private CheckBox sayToolCb;
    private CheckBox writeToolCb;
    private EditText imageWEt;
    private EditText imageHEt;
    private EditText imageApiEt;
    private EditText imageKeyEt;
    private TextView imageTestOut;
    private volatile boolean imageTestBusy = false;
    private RadioGroup imageEngineRg;
    private EditText imageLocalModelEt;
    private EditText imageLocalVaeEt;
    private EditText imageLocalStepsEt;
    private EditText imageLocalThreadsEt;
    private EditText imageLocalSamplerEt;
    private EditText imageLocalNegativeEt;
    private EditText imageLocalTimeoutEt;
    private TextView imageLocalState;

    public SettingsImagePage(Context ctx, UiKit ui, Prefs prefs, Host host) {
        this.ctx = ctx;
        this.ui = ui;
        this.prefs = prefs;
        this.host = host;
    }

    private static String raw(EditText et) {
        return et.getText().toString().trim();
    }

    /** 把这一页的输入写回设置；界面没建过就一个都不写，避免空值覆盖用户原配置。 */
    public void save() {
        if (renderToolCb != null) prefs.setB(Prefs.K_TOOL_RENDER, renderToolCb.isChecked());
        if (sayToolCb != null) prefs.setB(Prefs.K_TOOL_SAY, sayToolCb.isChecked());
        if (writeToolCb != null) prefs.setB(Prefs.K_TOOL_WRITE, writeToolCb.isChecked());
        if (imageCb != null) prefs.setB("image_gen_on", imageCb.isChecked());
        if (imageEngineRg != null) {
            View picked = imageEngineRg.findViewById(imageEngineRg.getCheckedRadioButtonId());
            Object tag = picked == null ? null : picked.getTag();
            prefs.setStr("image_engine", tag == null ? "auto" : String.valueOf(tag));
        }
        if (imageWEt != null) prefs.setI("image_w", SettingRule.in(raw(imageWEt), prefs.i("image_w", 512), 1, Integer.MAX_VALUE));
        if (imageHEt != null) prefs.setI("image_h", SettingRule.in(raw(imageHEt), prefs.i("image_h", 512), 1, Integer.MAX_VALUE));
        if (imageApiEt != null) prefs.setStr("image_api_base", imageApiEt.getText().toString().trim());
        if (imageKeyEt != null) prefs.setStr("image_api_key", imageKeyEt.getText().toString().trim());
        if (imageLocalModelEt != null) prefs.setStr("image_local_model", imageLocalModelEt.getText().toString().trim());
        if (imageLocalVaeEt != null) prefs.setStr("image_local_vae", imageLocalVaeEt.getText().toString().trim());
        if (imageLocalStepsEt != null) prefs.setI("image_local_steps", SettingRule.in(raw(imageLocalStepsEt), 20, 1, Integer.MAX_VALUE));
        if (imageLocalThreadsEt != null) prefs.setI("image_local_threads", SettingRule.in(raw(imageLocalThreadsEt), 0, 0, Integer.MAX_VALUE));
        if (imageLocalSamplerEt != null) prefs.setStr("image_local_sampler", imageLocalSamplerEt.getText().toString().trim());
        if (imageLocalNegativeEt != null) prefs.setStr("image_local_negative", imageLocalNegativeEt.getText().toString());
        if (imageLocalTimeoutEt != null) prefs.setI("image_local_timeout", SettingRule.in(raw(imageLocalTimeoutEt), 0, 0, Integer.MAX_VALUE));
    }

    private TextView saveButton() {
        return ui.saveButton(new Runnable() {
            public void run() {
                save();
                host.onSaved();
            }
        });
    }
    public LinearLayout build() {
        LinearLayout body = ui.newBody();
        body.addView(ui.groupLabel("工具开关"));
        renderToolCb = ui.check("允许 AI 用内置浏览器渲染网页并截图（RENDER）", prefs.toolRenderOn());
        body.addView(renderToolCb);
        sayToolCb = ui.check("允许 AI 生成语音文件（SAY）", prefs.toolSayOn());
        body.addView(sayToolCb);
        writeToolCb = ui.check("允许 AI 动文件（写、改、移动、删除、生成图片）", prefs.toolWriteOn());
        body.addView(writeToolCb);
        body.addView(ui.hint("这几项关掉后，对应指令会被直接拒绝并说明原因，不会背着你执行。"
                + "只读类（列目录、读文件、按名找、按内容搜、看文件信息、文档取字）不受影响。"));
        body.addView(ui.groupLabel("AI 能用的指令"));
        body.addView(ui.hint(com.codeagent.local.tool.Tools.catalog()));
        body.addView(ui.groupLabel("出图"));
        imageCb = ui.check("允许 AI 出图（对话里遇到「画一张…」会真的生成图片）",
                prefs.b("image_gen_on", true));
        body.addView(imageCb);
        body.addView(ui.hint("生成结果保存在工作区。电脑版那条线这里都有：本地扩散引擎随安装包一起进，"
                + "模型自己放；在线通道留作备用。手机性能不设限——步数、线程、尺寸、超时全部按你填的来跑。"));
        body.addView(ui.groupLabel("走哪条路"));
        imageEngineRg = new RadioGroup(ctx);
        imageEngineRg.setOrientation(RadioGroup.HORIZONTAL);
        String[] labels = {"自动（本地优先）", "只走本地", "只走在线"};
        String[] vals = {"auto", "local", "online"};
        String cur = prefs.str("image_engine", "auto");
        for (int i = 0; i < labels.length; i++) {
            RadioButton rb = new RadioButton(ctx);
            rb.setText(labels[i]);
            rb.setId(7300 + i);
            rb.setTag(vals[i]);
            rb.setTextSize(12.5f);
            rb.setChecked(vals[i].equals(cur));
            imageEngineRg.addView(rb);
        }
        body.addView(imageEngineRg);

        body.addView(ui.groupLabel("本地扩散"));
        // 输入类型必须是「文本类 + 地址变形」两个标志相或；只写变形标志等于没指定类型，
        // 键盘会退化成普通文本，填长路径时也拿不到地址补全。
        imageLocalModelEt = ui.fieldGroup(body, "模型文件绝对路径（.safetensors / .ckpt / .gguf；留空则自动在 models 目录里找）",
                prefs.str("image_local_model", ""),
                InputType.TYPE_CLASS_TEXT | InputType.TYPE_TEXT_VARIATION_URI);
        imageLocalVaeEt = ui.fieldGroup(body, "外挂 VAE 路径（可留空，模型自带就够）",
                prefs.str("image_local_vae", ""),
                InputType.TYPE_CLASS_TEXT | InputType.TYPE_TEXT_VARIATION_URI);
        imageLocalStepsEt = ui.fieldGroup(body, "步数（按需填，不设上限）",
                String.valueOf(prefs.i("image_local_steps", 20)), InputType.TYPE_CLASS_NUMBER);
        imageLocalThreadsEt = ui.fieldGroup(body, "线程数（0＝由引擎按机器自己定）",
                String.valueOf(prefs.i("image_local_threads", 0)), InputType.TYPE_CLASS_NUMBER);
        imageLocalSamplerEt = ui.fieldGroup(body, "采样器（留空用引擎默认，例如 euler_a / dpm++2m）",
                prefs.str("image_local_sampler", "euler_a"), InputType.TYPE_CLASS_TEXT);
        imageLocalNegativeEt = ui.fieldGroup(body, "负面提示词（可留空）",
                prefs.str("image_local_negative", ""), InputType.TYPE_CLASS_TEXT);
        imageLocalTimeoutEt = ui.fieldGroup(body, "单张超时秒数（0＝不限，按机器慢慢跑）",
                String.valueOf(prefs.i("image_local_timeout", 0)), InputType.TYPE_CLASS_NUMBER);
        LinearLayout rl = new LinearLayout(ctx);
        rl.setOrientation(LinearLayout.HORIZONTAL);
        rl.addView(ui.button("🔍 检查本地引擎", new OnClickListener() {
            @Override
            public void onClick(View v) {
                checkLocal();
            }
        }));
        rl.addView(ui.button("⬇ 把模型放进界面可见目录", new OnClickListener() {
            @Override
            public void onClick(View v) {
                Toast.makeText(ctx, "把模型放到：" + localModelDir(), Toast.LENGTH_LONG).show();
            }
        }));
        body.addView(rl);
        imageLocalState = ui.hint("点上面的按钮查一下本地引擎在不在、模型认没认到。");
        body.addView(imageLocalState);

        body.addView(ui.groupLabel("尺寸"));
        imageWEt = ui.fieldGroup(body, "宽（本地按 64 对齐，在线 256–2048）",
                String.valueOf(prefs.i("image_w", 512)), InputType.TYPE_CLASS_NUMBER);
        imageHEt = ui.fieldGroup(body, "高（同上）",
                String.valueOf(prefs.i("image_h", 512)), InputType.TYPE_CLASS_NUMBER);

        body.addView(ui.groupLabel("在线接口（走在线时才用）"));
        body.addView(ui.hint("留空用默认在线服务（免密，速度一般）。要换自己的服务，填一个带占位符的地址，"
                + "支持 {prompt} {width} {height} {seed} 四个占位符，例如：\n"
                + "https://你的服务/imagine?q={prompt}&w={width}&h={height}"));
        imageApiEt = ui.fieldGroup(body, "接口模板（留空＝默认在线服务）",
                prefs.str("image_api_base", ""), InputType.TYPE_TEXT_VARIATION_URI);
        imageKeyEt = ui.fieldGroup(body, "访问令牌（没有就留空）",
                prefs.str("image_api_key", ""), InputType.TYPE_CLASS_TEXT);

        body.addView(ui.groupLabel("试一张"));
        LinearLayout r = new LinearLayout(ctx);
        r.setOrientation(LinearLayout.HORIZONTAL);
        r.addView(ui.button("🎨 生成测试图", new OnClickListener() {
            @Override
            public void onClick(View v) {
                runImageTest();
            }
        }));
        body.addView(r);
        imageTestOut = ui.hint("还没试过。点上面的按钮会真的生成一张图，并告诉你存到哪、走的哪条路。");
        body.addView(imageTestOut);
        return body;
    }

    private String localModelDir() {
        File d = new File(ctx.getFilesDir(), "models");
        if (!d.exists()) d.mkdirs();
        return d.getAbsolutePath();
    }

    /** 查本地引擎：引擎在不在、模型认没认到，一次说清。 */
    private void checkLocal() {
        if (imageLocalState == null) return;
        save();
        String why = ImageLocal.ready(prefs);
        if (why.length() == 0) {
            File bin = ImageLocal.binary();
            File m = ImageLocal.model(prefs);
            imageLocalState.setText("本地引擎就绪。引擎：" + (bin == null ? "?" : bin.getName())
                    + "；模型：" + (m == null ? "?" : m.getName() + "（" + Math.max(1, m.length() / 1048576) + " MB）"));
        } else {
            imageLocalState.setText("还不能跑本地：" + why + "\n模型可以放在：" + localModelDir());
        }
    }

    /** 现场出一张图：不是假装成功，失败会把接口原话贴出来。 */
    private void runImageTest() {
        if (imageTestBusy || imageTestOut == null) return;
        imageTestBusy = true;
        imageTestOut.setText("正在出图…（首次可能要十几秒）");
        save();
        final Prefs p = prefs;
        new Thread(new Runnable() {
            @Override
            public void run() {
                Workspace w = new Workspace(ctx);
                final ImageGen.Result r = ImageGen.generate(w, p, "a small red apple on a white desk, soft light");
                imageTestOut.post(new Runnable() {
                    @Override
                    public void run() {
                        imageTestBusy = false;
                        if (r.ok) {
                            String via = "local".equals(r.via) ? "本地扩散引擎" : "在线通道";
                            imageTestOut.setText("出图成功（走的是" + via + "）：" + r.file + "（"
                                    + Math.max(1, r.bytes / 1024) + " KB），已存到工作区。"
                                    + (r.note.length() > 0 ? "\n" + r.note : ""));
                        } else {
                            imageTestOut.setText("出图失败：" + r.error);
                        }
                    }
                });
            }
        }, "image-test").start();
    }
}
