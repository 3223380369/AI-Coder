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
                + "默认全部推理在手机上完成；一旦你配置了远程接口（云端模型、在线出图、外部搜索），"
                + "那部分内容会离开这台手机——具体见下面「哪些数据会离开本机」。"));

        body.addView(ui.groupLabel("哪些数据会离开本机"));
        body.addView(ui.hint(privacyText()));

        body.addView(ui.groupLabel("运行信息"));
        engineInfo = ui.hint(runtimeText());
        body.addView(engineInfo);

        body.addView(ui.groupLabel("设备"));
        deviceInfo = ui.hint(deviceText());
        body.addView(deviceInfo);

        body.addView(ui.groupLabel("版本与更新"));
        body.addView(ui.hint("更新直接走 GitHub Releases（仓库 " + UpdateCheck.REPO + "），不经过任何中转服务。"
                + "点下面按钮会读最新 release，有新版本就下载 APK 交给系统安装器覆盖安装；"
                + "模型文件、会话、设置都不动。"));
        body.addView(ui.button("检查更新", new OnClickListener() {
            @Override
            public void onClick(View v) {
                if (ctx instanceof android.app.Activity) {
                    UpdateCheck.check((android.app.Activity) ctx, true);
                }
            }
        }));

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

    /**
     * 隐私披露：以前只写「全部推理在手机上完成」，但远程模型、在线出图、网页抓取
     * 都会把内容发出去。这里按真实链路一条条写，避免用户以为全程不出网。
     */
    private String privacyText() {
        StringBuilder sb = new StringBuilder();
        sb.append("1. 本地对话：模型权重、上下文、记忆、知识库都在本机；不联网也能用。\n");
        sb.append("2. 远程模型（设置里填了接口地址与密钥时）：整段对话与附件会发到该地址，"
                + "由对方服务处理并计费。\n");
        sb.append("3. 在线出图（没配本地图片模型时）：提示词会发到出图服务（默认 pollinations.ai）。\n");
        sb.append("4. 联网研究/抓网页：只发送你这次要查的关键词和要打开的网址；抓到的正文缓存在本机"
                + "（可在「数据与清理」里删）。\n");
        sb.append("5. 网页登录态：App 内置浏览器的 Cookie 只存在本机；勾了「第三方 Cookie」才会跟随跨站。\n");
        sb.append("6. 通知摘要：只读取你手动授权「通知使用权」后的通知，写到本机 notify.txt，不上传。\n");
        sb.append("7. 本机接口（OpenAI 兼容）：默认只监听本机；开放局域网时务必设令牌，"
                + "请求与回答走你自己的网络，不经过任何第三方服务器。\n");
        sb.append("8. 诊断与自检：只把结果写在本机日志，不会自动上传；要发给别人得你自己导出。");
        return sb.toString();
    }

    /** 每次进页面重算一遍，引擎换没换、内存多少都看当下。 */
    public void refresh() {
        if (engineInfo != null) engineInfo.setText(runtimeText());
        if (deviceInfo != null) deviceInfo.setText(deviceText());
    }

    private String runtimeText() {
        StringBuilder sb = new StringBuilder();
        sb.append("原生推理库：").append(LlmEngine.NATIVE_OK ? "已加载" : "未加载（CPU 架构不支持）").append("\n");
        // 以前这里写「可用内存上限：Runtime.maxMemory()」，读出来 576MB，跟下面「设备」里的
        // 「可用 4198MB」打对台——其实 576MB 是 Java 堆上限，不是整机可用内存，标签错了。
        // 现在两个数分开写清：整机可用内存（系统给的）走 DeviceProfile，堆上限单独标注它是什么。
        DeviceProfile dp = new DeviceProfile(ctx);
        sb.append("整机可用内存：").append(dp.availMb).append(" MB（物理 ").append(dp.totalMb).append(" MB）\n");
        sb.append("本进程堆上限：").append(Util.humanSize(Runtime.getRuntime().maxMemory()))
                .append("（JVM 堆，不是整机内存；模型权重走原生内存，不受这个数限制）\n");
        sb.append("CPU 核心：").append(Runtime.getRuntime().availableProcessors()).append("\n");
        sb.append("工作区：").append(new Workspace(ctx).dir().getAbsolutePath());
        return sb.toString();
    }

    private String deviceText() {
        DeviceProfile p = new DeviceProfile(ctx);
        return p.deviceLine() + "\n" + p.summary();
    }
}
