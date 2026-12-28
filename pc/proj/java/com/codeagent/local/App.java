package com.codeagent.local;

import android.app.Application;
import java.io.File;
import java.io.FileOutputStream;
import java.io.PrintWriter;
import java.util.Date;

/** 进程级启动探针：记录启动阶段与未捕获异常，便于在屏蔽 logcat 的机型上排障。 */
public class App extends Application {

    public static volatile long startedAt = 0;

    @Override
    public void onCreate() {
        super.onCreate();
        startedAt = System.currentTimeMillis();
        boot("Application.onCreate");
        Thread.setDefaultUncaughtExceptionHandler(new Thread.UncaughtExceptionHandler() {
            @Override
            public void uncaughtException(Thread t, Throwable e) {
                boot("CRASH on " + t.getName());
                write(e);
                android.os.Process.killProcess(android.os.Process.myPid());
                System.exit(10);
            }
        });
    }

    private static App instance;

    /** 应用私有目录；组件初始化前也有安全兜底。 */
    public static File dir() {
        return instance != null ? instance.getFilesDir() : new File("/data/local/tmp");
    }

    /** 全局 Context（Application）；未初始化时返回 null，调用方需判空。 */
    public static android.content.Context ctx() {
        return instance;
    }

    @Override
    public void attachBaseContext(android.content.Context base) {
        super.attachBaseContext(base);
        instance = this;
    }

    static void boot(String tag) {
        try {
            File f = new File(instance != null ? instance.getFilesDir() : new File("/data/local/tmp"), "boot.txt");
            FileOutputStream fo = new FileOutputStream(f, true);
            PrintWriter pw = new PrintWriter(fo);
            pw.println(new Date() + " pid=" + android.os.Process.myPid() + " " + tag);
            pw.close();
        } catch (Throwable ignored) {
        }
    }

    static void dump(String name, String text) {
        writeTo(name, text, false);
    }

    static void append(String name, String text) {
        writeTo(name, text, true);
    }

    private static void writeTo(String name, String text, boolean appendMode) {
        try {
            File f = new File(instance != null ? instance.getFilesDir() : new File("/data/local/tmp"), name);
            // 日志轮转：长期跑同一个 App，boot/调试日志会一直涨；超过 512K 就只留最后 256K，
            // 既保住最近的证据，又不把用户存储和读日志的速度拖垮。
            if (appendMode && f.exists() && f.length() > 512L * 1024) {
                try {
                    java.io.RandomAccessFile raf = new java.io.RandomAccessFile(f, "rw");
                    long keep = 256L * 1024;
                    long start = Math.max(0, raf.length() - keep);
                    byte[] tail = new byte[(int) (raf.length() - start)];
                    raf.seek(start);
                    raf.readFully(tail);
                    raf.setLength(0);
                    raf.seek(0);
                    raf.write("…（更早的日志已滚动清理）\n".getBytes("UTF-8"));
                    raf.write(tail);
                    raf.close();
                } catch (Throwable ignored) {
                }
            }
            PrintWriter pw = new PrintWriter(new java.io.OutputStreamWriter(
                    new FileOutputStream(f, appendMode), "UTF-8"));
            pw.println(text);
            pw.close();
        } catch (Throwable ignored) {
        }
    }

    static void write(Throwable e) {
        try {
            File f = new File(instance != null ? instance.getFilesDir() : new File("/data/local/tmp"), "crash.txt");
            PrintWriter pw = new PrintWriter(new FileOutputStream(f, true));
            pw.println("=== " + new Date() + " pid=" + android.os.Process.myPid());
            e.printStackTrace(pw);
            Throwable c = e.getCause();
            while (c != null) {
                pw.println("-- cause --");
                c.printStackTrace(pw);
                c = c.getCause();
            }
            pw.println();
            pw.close();
        } catch (Throwable ignored) {
        }
    }
}