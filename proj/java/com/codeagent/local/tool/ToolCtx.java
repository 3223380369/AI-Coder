package com.codeagent.local.tool;


import com.codeagent.local.Prefs;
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

    /**
     * 在工作区里要一个不会撞名的文件。
     * 以前语音、网页截图都是「前缀_秒级时间戳」，同一秒内做两次，第二个直接把第一个覆盖掉，
     * 用户只看到一个文件，还以为少生成了。这里秒级时间戳后面再带自增序号，撞了就加一。
     */
    public File uniqueFile(String prefix, String ext) {
        String stamp = new java.text.SimpleDateFormat("MMdd_HHmmss", java.util.Locale.US)
                .format(new java.util.Date());
        for (int i = 0; i < 1000; i++) {
            String nm = prefix + stamp + (i == 0 ? "" : "_" + i) + ext;
            File out = path(nm);
            if (out != null && !out.exists()) return out;
        }
        return path(prefix + System.currentTimeMillis() + ext);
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
            // POSIX 下 renameTo 可以直接覆盖，先试一次：不删原文件，就没有“删完改名失败”的空窗
            if (tmp.renameTo(f)) {
                tmp = null;
                return true;
            }
            // 不支持覆盖改名时：旧文件先改名留底，再改名，失败就还原回去
            File bak = new File(f.getAbsolutePath() + ".bak");
            if (bak.exists()) bak.delete();
            if (!f.exists()) return directWrite(f, data, tmp);
            if (!f.renameTo(bak)) return directWrite(f, data, tmp);
            if (tmp.renameTo(f)) {
                bak.delete();
                tmp = null;
                return true;
            }
            bak.renameTo(f);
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
        return files(maxDepth, 0);
    }

    /**
     * maxFiles<=0 表示不设上限（设置里填 0）。
     * 以前写死 4000：项目一大，FIND/GREP 就悄悄只扫前 4000 个文件，结果少了也不说。
     */
    public List<File> files(int maxDepth, int maxFiles) {
        if (maxFiles <= 0 && prefs != null) {
            maxFiles = prefs.i(Prefs.K_FS_SCAN_CAP, 0);
        }
        List<File> out = new ArrayList<File>();
        walk(ws.dir(), 0, maxDepth, out, maxFiles);
        return out;
    }

    private static final String[] SKIP = {".git", "node_modules", "build", ".trash", ".cache", "__pycache__"};

    private void walk(File dir, int depth, int maxDepth, List<File> out, int maxFiles) {
        if (dir == null) return;
        File[] fs = dir.listFiles();
        if (fs == null) return;
        for (File f : fs) {
            if (maxFiles > 0 && out.size() >= maxFiles) return;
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
                walk(f, depth + 1, maxDepth, out, maxFiles);
            } else {
                out.add(f);
            }
        }
    }
}
