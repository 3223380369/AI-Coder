package com.codeagent.local.tool;

import com.codeagent.local.*;

import android.content.Context;

import java.io.File;
import java.io.FileOutputStream;
import java.io.InputStream;
import java.util.ArrayList;
import java.util.List;

/**
 * 工具执行时的上下文：只给工具它真正需要的东西（工作区、配置、浏览器、跑代码），
 * 不给整个 Agent，避免工具反过来依赖主循环内部状态，以后拆分才不会牵连。
 */
public class ToolCtx {

    public final Context app;
    public final Workspace ws;
    public final Prefs prefs;
    public final BrowserController browser;
    public final CodeRunner runner;
    public final Agent.Listener listener;

    public ToolCtx(Context app, Workspace ws, Prefs prefs, BrowserController browser,
                   CodeRunner runner, Agent.Listener listener) {
        this.app = app;
        this.ws = ws;
        this.prefs = prefs;
        this.browser = browser;
        this.runner = runner;
        this.listener = listener;
    }

    /** 给用户看的一行进度提示（不是给模型看的）。 */
    public void note(String text) {
        if (listener != null) {
            try {
                listener.onNote(text);
            } catch (Throwable ignored) {
            }
        }
    }

    public File root() {
        return ws.dir();
    }

    /**
     * 把「工作区相对路径」解析成真实文件，并保证结果一定落在工作区里面。
     * 具体校验在 SafePath 里（纯 Java，电脑上可测）。
     */
    public File path(String rel) {
        return SafePath.resolve(ws.dir(), rel);
    }

    /** 真实文件 → 工作区相对路径。 */
    public String rel(File f) {
        return SafePath.rel(ws.dir(), f);
    }

    /** 读文本，失败或太大（>8MB）返回 null。 */
    public static String readText(File f) {
        try {
            if (f == null || !f.isFile()) return null;
            if (f.length() > 8L * 1024 * 1024) return null;
            byte[] b = new byte[(int) Math.min(Integer.MAX_VALUE, f.length())];
            InputStream in = new java.io.FileInputStream(f);
            try {
                int off = 0;
                while (off < b.length) {
                    int n = in.read(b, off, b.length - off);
                    if (n <= 0) break;
                    off += n;
                }
            } finally {
                in.close();
            }
            return new String(b, "UTF-8");
        } catch (Throwable t) {
            return null;
        }
    }

    /**
     * 写文本（UTF-8），父目录自动建。
     * 先写同目录临时文件再改名：中途被杀或断电，要么还是旧内容，要么是新内容，
     * 不会留下一个半截的坏文件（原来直接覆盖原文件，写到一半死掉就把用户文件毁了）。
     */
    public static boolean writeText(File f, String text) {
        File tmp = null;
        byte[] data;
        try {
            data = text.getBytes("UTF-8");
        } catch (Throwable t) {
            return false;
        }
        try {
            File p = f.getParentFile();
            if (p != null && !p.exists()) p.mkdirs();
            tmp = new File(f.getAbsolutePath() + ".tmp");
            FileOutputStream os = new FileOutputStream(tmp);
            try {
                os.write(data);
                os.flush();
            } finally {
                os.close();
            }
            if (f.exists() && !f.delete()) {
                return directWrite(f, data, tmp);
            }
            if (tmp.renameTo(f)) {
                tmp = null;
                return true;
            }
            return directWrite(f, data, tmp);
        } catch (Throwable t) {
            return false;
        } finally {
            try {
                if (tmp != null) tmp.delete();
            } catch (Throwable ignored) {
            }
        }
    }

    /** 改名走不通时的退路：直接覆盖，至少保证内容写进去。 */
    private static boolean directWrite(File f, byte[] data, File tmp) {
        try {
            FileOutputStream d = new FileOutputStream(f);
            try {
                d.write(data);
                d.flush();
            } finally {
                d.close();
            }
            if (tmp != null) tmp.delete();
            return true;
        } catch (Throwable t) {
            return false;
        }
    }

    /** 递归收集工作区里的文件，跳过垃圾目录与隐藏回收站。 */
    public List<File> files(int maxDepth) {
        List<File> out = new ArrayList<File>();
        walk(ws.dir(), 0, maxDepth, out);
        return out;
    }

    private static final String[] SKIP = {".git", "node_modules", "build", ".trash", ".cache", "__pycache__"};

    private void walk(File dir, int depth, int maxDepth, List<File> out) {
        if (dir == null) return;
        File[] fs = dir.listFiles();
        if (fs == null) return;
        for (File f : fs) {
            if (out.size() >= 4000) return;
            String nm = f.getName();
            if (f.isDirectory()) {
                boolean skip = false;
                for (String s : SKIP) {
                    if (s.equalsIgnoreCase(nm)) {
                        skip = true;
                        break;
                    }
                }
                if (skip || depth >= maxDepth) continue;
                walk(f, depth + 1, maxDepth, out);
            } else {
                out.add(f);
            }
        }
    }
}
