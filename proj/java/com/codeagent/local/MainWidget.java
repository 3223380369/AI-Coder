package com.codeagent.local;

import android.app.PendingIntent;
import android.appwidget.AppWidgetManager;
import android.appwidget.AppWidgetProvider;
import android.content.ComponentName;
import android.content.Context;
import android.content.Intent;
import android.net.Uri;
import android.widget.RemoteViews;

/**
 * 桌面小组件。只做三件事：进对话、问一句、跑早报。
 *
 * <p>小组件里不放推理逻辑：系统给小组件的时间只有几秒，模型加载都不够。
 * 所以点「早报」只是把应用叫起来，带上一条指令，真正的生成还在 Activity 里跑。
 */
public class MainWidget extends AppWidgetProvider {

    static void refresh(Context c) {
        try {
            AppWidgetManager m = AppWidgetManager.getInstance(c);
            ComponentName cn = new ComponentName(c, MainWidget.class);
            int[] ids = m.getAppWidgetIds(cn);
            if (ids == null) return;
            for (int id : ids) m.updateAppWidget(id, build(c));
        } catch (Throwable ignored) {
        }
    }

    private static RemoteViews build(Context c) {
        RemoteViews v = new RemoteViews(c.getPackageName(), R.layout.widget_main);
        v.setTextViewText(R.id.wSub, c.getString(R.string.widget_sub));
        v.setOnClickPendingIntent(R.id.wTitle, open(c, "", 1));
        v.setOnClickPendingIntent(R.id.wAsk, open(c, "focus", 2));
        v.setOnClickPendingIntent(R.id.wBrief, open(c, "brief", 3));
        return v;
    }

    private static PendingIntent open(Context c, String what, int code) {
        Intent i = new Intent(c, MainActivity.class);
        i.setFlags(Intent.FLAG_ACTIVITY_NEW_TASK | Intent.FLAG_ACTIVITY_SINGLE_TOP);
        if (what.length() > 0) i.putExtra("widget", what);
        // requestCode 不同，几个点击才不会互相覆盖
        i.setData(Uri.parse("aicoder://widget/" + code));
        return PendingIntent.getActivity(c, code, i,
                PendingIntent.FLAG_UPDATE_CURRENT | PendingIntent.FLAG_IMMUTABLE);
    }

    @Override
    public void onUpdate(Context c, AppWidgetManager m, int[] ids) {
        for (int id : ids) m.updateAppWidget(id, build(c));
    }

    @Override
    public void onEnabled(Context c) {
        WidgetBrief.schedule(c);
    }

    @Override
    public void onDisabled(Context c) {
        // 早报是独立开关，不跟着小部件走：以前移除最后一个小部件就把早报一起取消了，
        // 用户明明在设置里开着「每天 7:30 提醒」，结果什么都没收到也不会知道原因。
        // 这里只把闹钟按「早报开关」重新对一遍：开着就留着，关着才真正取消。
        WidgetBrief.schedule(c);
    }
}
