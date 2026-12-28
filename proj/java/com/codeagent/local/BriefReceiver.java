package com.codeagent.local;

import android.app.Notification;
import android.app.NotificationChannel;
import android.app.NotificationManager;
import android.app.PendingIntent;
import android.content.BroadcastReceiver;
import android.content.Context;
import android.content.Intent;
import android.os.Build;

/**
 * 早报闹钟的接收方：到点只发一条通知，点开才真正生成。
 * 不在后台偷偷加载模型——那样既费电，也会在用户毫不知情时把内存吃掉。
 */
public class BriefReceiver extends BroadcastReceiver {

    private static final String CH = "ai_brief";
    private static final int ID = 42;

    @Override
    public void onReceive(Context c, Intent intent) {
        try {
            Prefs p = new Prefs(c);
            if (!p.b(WidgetBrief.K_ON, false)) return;
            NotificationManager nm = (NotificationManager) c.getSystemService(Context.NOTIFICATION_SERVICE);
            if (nm == null) return;
            if (Build.VERSION.SDK_INT >= 26) {
                if (nm.getNotificationChannel(CH) == null) {
                    NotificationChannel ch = new NotificationChannel(CH, "每日早报",
                            NotificationManager.IMPORTANCE_DEFAULT);
                    ch.setShowBadge(true);
                    nm.createNotificationChannel(ch);
                }
            }
            Intent open = new Intent(c, MainActivity.class);
            open.setFlags(Intent.FLAG_ACTIVITY_NEW_TASK | Intent.FLAG_ACTIVITY_SINGLE_TOP);
            open.putExtra("widget", "brief");
            open.setData(android.net.Uri.parse("aicoder://brief/" + System.currentTimeMillis()));
            PendingIntent pi = PendingIntent.getActivity(c, 72, open,
                    PendingIntent.FLAG_UPDATE_CURRENT | PendingIntent.FLAG_IMMUTABLE);

            String topic = p.str(WidgetBrief.K_TOPIC, "").trim();
            if (topic.length() == 0) topic = "今天值得关注的科技与 AI 消息";

            Notification.Builder b = Build.VERSION.SDK_INT >= 26
                    ? new Notification.Builder(c, CH) : new Notification.Builder(c);
            b.setContentTitle("今天的早报好了没？")
                    .setContentText("点一下，用本地模型按你设的主题查一遍：" + topic)
                    .setSmallIcon(android.R.drawable.ic_menu_search)
                    .setAutoCancel(true)
                    .setContentIntent(pi);
            nm.notify(ID, b.build());
            App.append("debug_pipeline.txt", "[早报] 已提醒 · 主题：" + topic);
        } catch (Throwable t) {
            App.append("debug_pipeline.txt", "[早报] 提醒失败：" + t);
        } finally {
            // 排下一天的
            WidgetBrief.schedule(c);
        }
    }
}
