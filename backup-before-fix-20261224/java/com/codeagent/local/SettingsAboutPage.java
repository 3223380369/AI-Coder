package com.codeagent.local;

import android.content.Context;
import android.view.View;
import android.view.View.OnClickListener;
import android.widget.LinearLayout;
import android.widget.TextView;

/**
 * 设置 · 关于页。
 * 只是把「这软件是干什么的」「当前运行信息」「设备底子」摆出来，外加两个快捷入口。
 * 运行信息与设备信息都是本页自己现算的，不依赖主设置页回填，避免两页共用一个控件。
 */
public class SettingsAboutPage {

    /** 页面只需要能跳转到别的设置页。 */
    public interface Host {
        void openPage(int idx);
    }

    private final Context ctx;
    private final UiKit ui;
    private final Host host;

    private TextView engineInfo;
    private TextView deviceInfo;

    public SettingsAboutPage(Context ctx, UiKit ui, Host host) {
        this.ctx = ctx;
        this.ui = ui;
        this.host = host;
    }

    public LinearLayout build() {
        LinearLayout body = ui.newBody();
        body.addView(ui.groupLabel("AI 码匠"));
        body.addView(ui.hint("本地 GGUF 模型 + 内置 Linux 沙箱 + 联网研究（带引用）+ 音频三合。"
                + "全部推理在手机上完成，联网只在你发起的检索时发生。"));

        body.addView(ui.groupLabel("运行信息"));
        engineInfo = ui.hint(runtimeText());
        body.addView(engineInfo);

        body.addView(ui.groupLabel("设备"));
        deviceInfo = ui.hint(deviceText());
        body.addView(deviceInfo);

        body.addView(ui.groupLabel("快捷入口"));
        LinearLayout row = new LinearLayout(ctx);
        row.setOrientation(LinearLayout.HORIZONTAL);
        row.addView(ui.button("日志与自检", new OnClickListener() {
            @Override
            public void onClick(View v) {
                host.openPage(5);
            }
        }));
        row.addView(ui.button("数据与清理", new OnClickListener() {
            @Override
            public void onClick(View v) {
                host.openPage(6);
            }
        }));
        body.addView(row);
        return body;
    }

    /** 每次进页面重算一遍，引擎换没换、内存多少都看当下。 */
    public void refresh() {
        if (engineInfo != null) engineInfo.setText(runtimeText());
        if (deviceInfo != null) deviceInfo.setText(deviceText());
    }

    private String runtimeText() {
        StringBuilder sb = new StringBuilder();
        sb.append("原生推理库：").append(LlmEngine.NATIVE_OK ? "已加载" : "未加载（CPU 架构不支持）").append("\n");
        sb.append("可用内存上限：").append(Util.humanSize(Runtime.getRuntime().maxMemory())).append("\n");
        sb.append("CPU 核心：").append(Runtime.getRuntime().availableProcessors()).append("\n");
        sb.append("工作区：").append(new Workspace(ctx).dir().getAbsolutePath());
        return sb.toString();
    }

    private String deviceText() {
        DeviceProfile p = new DeviceProfile(ctx);
        return p.deviceLine() + "\n" + p.summary();
    }
}
