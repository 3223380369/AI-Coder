package com.codeagent.local;

import android.content.Context;
import android.view.View;
import android.view.View.OnClickListener;
import android.widget.LinearLayout;

/**
 * 设置里的「备份与恢复」整页：把配置、对话、模型清单打包成一个文件带走。
 *
 * <p>纯按钮页，不读任何输入框，所以搬出来没有保存漏项的风险。
 */
final class SettingsBackupPage {

    interface Host {
        void exportBackup();

        void importBackup();
    }

    private final Context ctx;
    private final UiKit ui;
    private final Host host;

    SettingsBackupPage(Context ctx, UiKit ui, Host host) {
        this.ctx = ctx;
        this.ui = ui;
        this.host = host;
    }
    LinearLayout build() {
        LinearLayout body = ui.newBody();
        body.addView(ui.groupLabel("备份内容"));
        body.addView(ui.hint("配置（模型路径、上下文、线程、搜索与 API 开关等）+ 对话历史 + 模型清单（文件名与体积）。"
                + "模型权重太大，不会打进包里；换机后把 gguf 放回 Download/gguf 即可（当前目录见「模型文件管理」顶部）。"
                + "\n大小上限（都会如实写在导出结果里）：单个文档 >8MB 跳过；工作区+文档合计 >64MB 就停；"
                + "知识库索引 kb.bin >32MB 不进包（恢复后点一次「重建索引」）。"));
        body.addView(ui.groupLabel("导出"));
        LinearLayout r1 = new LinearLayout(ctx);
        r1.setOrientation(LinearLayout.HORIZONTAL);
        r1.addView(ui.button("⬆️ 导出备份 zip", new OnClickListener() {
            @Override
            public void onClick(View v) {
                host.exportBackup();
            }
        }));
        body.addView(r1);
        body.addView(ui.hint("选保存位置（建议存到「下载」）。恢复时选同一个 zip。"));
        body.addView(ui.groupLabel("恢复"));
        LinearLayout r2 = new LinearLayout(ctx);
        r2.setOrientation(LinearLayout.HORIZONTAL);
        r2.addView(ui.button("⬇️ 从 zip 恢复", new OnClickListener() {
            @Override
            public void onClick(View v) {
                host.importBackup();
            }
        }));
        body.addView(r2);
        body.addView(ui.hint("恢复会覆盖当前配置与会话。写完配置后请完全退出 App 再打开，否则内存里的旧配置会盖回去。"));
        return body;
    }
}
