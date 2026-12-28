package com.codeagent.local;

import android.content.BroadcastReceiver;
import android.content.Context;
import android.content.Intent;

/**
 * 开机 / 应用更新后把「每日早报」的闹钟重新排上。
 *
 * <p>Android 的闹钟不跨重启存活，以前只在开启早报那一刻排一次，
 * 于是手机一重启，早报就永远不来了，而设置里还显示「已开启」。
 * 这里只管重排，不加载模型：到点仍然只发一条通知，点开才真的跑。
 */
public class BootReceiver extends BroadcastReceiver {

    @Override
    public void onReceive(Context c, Intent intent) {
        try {
            String a = intent == null ? "" : intent.getAction();
            if (!Intent.ACTION_BOOT_COMPLETED.equals(a)
                    && !Intent.ACTION_MY_PACKAGE_REPLACED.equals(a)
                    && !"android.intent.action.QUICKBOOT_POWERON".equals(a)) {
                return;
            }
            Prefs p = new Prefs(c);
            if (!p.b(WidgetBrief.K_ON, false)) return;
            WidgetBrief.schedule(c);
            App.append("debug_pipeline.txt", "[早报] " + a + " 后重排成功");
        } catch (Throwable t) {
            App.append("debug_pipeline.txt", "[早报] 开机重排失败：" + t);
        }
    }
}
