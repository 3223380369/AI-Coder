package com.codeagent.local;

import android.app.Notification;
import android.os.Bundle;
import android.service.notification.NotificationListenerService;
import android.service.notification.StatusBarNotification;

import java.text.SimpleDateFormat;
import java.util.Date;
import java.util.Locale;

/**
 * 通知收集：只读通知的「应用名 / 标题 / 正文」，记在本机一个文本文件里，供「通知摘要」用。
 *
 * <p>刻意不做的事：不读屏幕、不做无障碍、不模拟点击、不改任何系统设置、不联网上传。
 * 无障碍那套能做的事更多，但它在合规与反诈上是重点管控对象（要求目的明确、最小必要、可即时退出），
 * 装进普通应用里容易被当成木马，所以这条路不走。
 *
 * <p>这条服务必须由用户在系统「通知使用权」里手动开启，App 无法自己打开，也无法绕过。
 */
public class NotifyWatcher extends NotificationListenerService {

    /** 每天最多记多少条：防止某个刷屏应用把文件写爆。 */
    private static final int MAX_PER_DAY = 300;

    private static String day = "";
    private static int count = 0;

    private final SimpleDateFormat fmt = new SimpleDateFormat("MM-dd HH:mm", Locale.CHINA);

    @Override
    public void onNotificationPosted(StatusBarNotification sbn) {
        try {
            if (sbn == null || sbn.getNotification() == null) return;
            String pkg = sbn.getPackageName();
            if (pkg == null || pkg.equals(getPackageName())) return;
            Notification n = sbn.getNotification();
            // 常驻通知（正在播放、正在下载、前台服务）不是「消息」，记下来只会污染摘要
            if ((n.flags & Notification.FLAG_ONGOING_EVENT) != 0) return;
            if ((n.flags & Notification.FLAG_GROUP_SUMMARY) != 0) return;
            Bundle ex = n.extras;
            if (ex == null) return;
            CharSequence title = ex.getCharSequence(Notification.EXTRA_TITLE);
            CharSequence text = ex.getCharSequence(Notification.EXTRA_TEXT);
            if (text == null) text = ex.getCharSequence(Notification.EXTRA_BIG_TEXT);
            String t = title == null ? "" : title.toString().trim();
            String b = text == null ? "" : text.toString().trim();
            if (t.length() == 0 && b.length() == 0) return;
            if (b.length() == 0 && t.length() == 0) return;

            String today = new SimpleDateFormat("yyyyMMdd", Locale.CHINA).format(new Date());
            if (!today.equals(day)) {
                day = today;
                count = 0;
            }
            if (count >= MAX_PER_DAY) return;
            count++;

            String line = fmt.format(new Date()) + "\t" + label(pkg) + "\t"
                    + oneLine(t, 60) + "\t" + oneLine(b, 160);
            App.append("notify.txt", line);
        } catch (Throwable ignored) {
        }
    }

    /** 应用名取不到就用包名末段，别显示成一串 com.xxx.yyy。 */
    private String label(String pkg) {
        try {
            android.content.pm.PackageManager pm = getPackageManager();
            android.content.pm.ApplicationInfo ai = pm.getApplicationInfo(pkg, 0);
            CharSequence name = pm.getApplicationLabel(ai);
            if (name != null && name.length() > 0) return name.toString();
        } catch (Throwable ignored) {
        }
        int i = pkg.lastIndexOf('.');
        return i >= 0 && i + 1 < pkg.length() ? pkg.substring(i + 1) : pkg;
    }

    private static String oneLine(String s, int max) {
        String t = s.replace("\r", " ").replace("\n", " ").replace("\t", " ");
        t = t.replaceAll("\\s+", " ").trim();
        if (t.length() > max) t = t.substring(0, max) + "…";
        return t;
    }
}
