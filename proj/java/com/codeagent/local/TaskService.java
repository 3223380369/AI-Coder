package com.codeagent.local;

import android.app.Notification;
import android.app.NotificationChannel;
import android.app.NotificationManager;
import android.app.PendingIntent;
import android.app.Service;
import android.content.Context;
import android.content.Intent;
import android.os.Build;
import android.os.IBinder;

/**
 * 长任务前台服务：研究/推理跑在 Activity 线程里，用户切出去或锁屏时如果进程被回收，
 * 任务就断。这里挂一个常驻通知把进程抬成前台，跑完就停。
 * 不持有推理逻辑，只负责「别让系统把 App 杀掉」。
 */
public class TaskService extends Service {

    private static final String CH = "ai_tasks";
    private static final int ID = 41;
    private static volatile boolean running = false;

    /**
     * 返回「真的发出去了」：抛异常时如实返回 false，调用方不能把状态写成已开启。
     *
     * 另外加了一层自愈：系统有时会先抛「不允许后台启动前台服务」，
     * 过一会儿（比如回到前台再切后台）就允许了。第一次失败不再等于彻底失败，
     * 会在后台线程再试最多 3 次，并把每次结果写进日志，方便对照真实状态。
     */
    public static boolean start(final Context c, final String text) {
        try {
            issue(c, text);
            verifyLater(c, text, 0);
            return true;
        } catch (Throwable t) {
            App.append("debug_pipeline.txt", "[前台服务] 首次启动失败：" + t + "，转后台重试");
            retryLater(c, text, 1);
            return false;
        }
    }

    private static void issue(Context c, String text) {
        Intent i = new Intent(c, TaskService.class);
        i.putExtra("text", text);
        if (Build.VERSION.SDK_INT >= 26) c.startForegroundService(i);
        else c.startService(i);
    }

    /** 起来之后核对一次：running 没变成 true 说明通知没能挂上，如实记日志。 */
    private static void verifyLater(final Context c, final String text, final int round) {
        new Thread(new Runnable() {
            @Override
            public void run() {
                try {
                    Thread.sleep(1200);
                } catch (InterruptedException ignored) {
                }
                if (running) return;
                App.append("debug_pipeline.txt", "[前台服务] 发出去了但没起来（第 " + (round + 1) + " 次）");
                if (round < 3) retryLater(c, text, round + 1);
            }
        }, "task-service-verify").start();
    }

    private static void retryLater(final Context c, final String text, final int round) {
        if (round > 3) return;
        new Thread(new Runnable() {
            @Override
            public void run() {
                try {
                    Thread.sleep(600L * round);
                } catch (InterruptedException ignored) {
                }
                try {
                    issue(c, text);
                    App.append("debug_pipeline.txt", "[前台服务] 第 " + round + " 次重试已发出");
                    verifyLater(c, text, round);
                } catch (Throwable t) {
                    App.append("debug_pipeline.txt", "[前台服务] 第 " + round + " 次重试失败：" + t);
                    retryLater(c, text, round + 1);
                }
            }
        }, "task-service-retry").start();
    }

    public static void stop(Context c) {
        try {
            c.stopService(new Intent(c, TaskService.class));
        } catch (Throwable ignored) {
        }
    }

    public static boolean isRunning() {
        return running;
    }

    @Override
    public int onStartCommand(Intent intent, int flags, int startId) {
        running = true;
        String text = intent == null ? "任务进行中" : intent.getStringExtra("text");
        if (text == null || text.length() == 0) text = "任务进行中";

        if (Build.VERSION.SDK_INT >= 26) {
            NotificationManager nm = (NotificationManager) getSystemService(NOTIFICATION_SERVICE);
            if (nm.getNotificationChannel(CH) == null) {
                NotificationChannel ch = new NotificationChannel(CH, "长任务", NotificationManager.IMPORTANCE_LOW);
                ch.setShowBadge(false);
                nm.createNotificationChannel(ch);
            }
        }
        Intent open = new Intent(this, MainActivity.class);
        open.setFlags(Intent.FLAG_ACTIVITY_SINGLE_TOP);
        PendingIntent pi = PendingIntent.getActivity(this, 0, open,
                PendingIntent.FLAG_UPDATE_CURRENT | PendingIntent.FLAG_IMMUTABLE);
        Notification.Builder b = Build.VERSION.SDK_INT >= 26
                ? new Notification.Builder(this, CH) : new Notification.Builder(this);
        b.setContentTitle("AI码匠 · 后台任务")
                .setContentText(text)
                .setSmallIcon(android.R.drawable.stat_sys_download)
                .setOngoing(true)
                .setContentIntent(pi);
        startForeground(ID, b.build());
        return START_NOT_STICKY;
    }

    @Override
    public void onDestroy() {
        running = false;
        try {
            stopForeground(true);
        } catch (Throwable ignored) {
        }
        super.onDestroy();
    }

    @Override
    public IBinder onBind(Intent intent) {
        return null;
    }
}
