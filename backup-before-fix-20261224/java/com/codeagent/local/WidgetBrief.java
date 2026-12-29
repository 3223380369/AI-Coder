package com.codeagent.local;

import android.app.AlarmManager;
import android.app.PendingIntent;
import android.content.Context;
import android.content.Intent;

import java.util.Calendar;

/**
 * 每天固定时间提醒一次「早报」。
 *
 * <p>这里刻意不在闹钟里加载模型：那会在用户不知情的时候占内存、耗电，还容易被系统杀掉一半。
 * 到点只发一条通知，点一下才真的跑——要花多少算力，由用户点那一下决定。
 */
public final class WidgetBrief {

    static final String ACTION = "com.codeagent.local.BRIEF";

    public static final String K_ON = "brief_on";
    public static final String K_HOUR = "brief_hour";
    public static final String K_MIN = "brief_min";
    public static final String K_TOPIC = "brief_topic";

    private WidgetBrief() {
    }

    /** 排下一次。每次触发后由接收方再排一次，避免长周期重复闹钟漂移。 */
    static void schedule(Context c) {
        try {
            Prefs p = new Prefs(c);
            if (!p.b(K_ON, false)) {
                cancel(c);
                return;
            }
            int hour = Math.max(0, Math.min(23, p.i(K_HOUR, 7)));
            int min = Math.max(0, Math.min(59, p.i(K_MIN, 30)));
            Calendar cal = Calendar.getInstance();
            cal.set(Calendar.HOUR_OF_DAY, hour);
            cal.set(Calendar.MINUTE, min);
            cal.set(Calendar.SECOND, 0);
            cal.set(Calendar.MILLISECOND, 0);
            if (cal.getTimeInMillis() <= System.currentTimeMillis()) {
                cal.add(Calendar.DAY_OF_MONTH, 1);
            }
            AlarmManager am = (AlarmManager) c.getSystemService(Context.ALARM_SERVICE);
            if (am == null) return;
            PendingIntent pi = pending(c);
            // 精确闹钟要额外权限，这里用「大致准时」的档位：早报晚几分钟无所谓，还省电
            am.set(AlarmManager.RTC_WAKEUP, cal.getTimeInMillis(), pi);
            App.append("debug_pipeline.txt", "[早报] 下次 " + cal.getTime());
        } catch (Throwable t) {
            App.append("debug_pipeline.txt", "[早报] 排不上：" + t);
        }
    }

    static void cancel(Context c) {
        try {
            AlarmManager am = (AlarmManager) c.getSystemService(Context.ALARM_SERVICE);
            if (am != null) am.cancel(pending(c));
        } catch (Throwable ignored) {
        }
    }

    private static PendingIntent pending(Context c) {
        Intent i = new Intent(c, BriefReceiver.class);
        i.setAction(ACTION);
        return PendingIntent.getBroadcast(c, 71, i,
                PendingIntent.FLAG_UPDATE_CURRENT | PendingIntent.FLAG_IMMUTABLE);
    }
}
