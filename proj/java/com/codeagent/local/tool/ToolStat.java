package com.codeagent.local.tool;


import com.codeagent.local.Prefs;
import com.codeagent.local.*;

import java.io.File;
import java.io.FileInputStream;
import java.security.MessageDigest;
import java.text.SimpleDateFormat;
import java.util.Date;
import java.util.Locale;

/**
 * 文件信息：大小、行数、修改时间、校验值。
 * 回答里要写"多少行""多大""是不是这个版本"时，必须用它拿真实值，不许估。
 */
public class ToolStat implements Tool {

    public String name() {
        return "STAT";
    }

    public String help() {
        return "<<STAT: 相对路径>> 取文件真实信息（字节数、行数、修改时间、校验值）；"
                + "要给用户报大小或行数前必须先跑它";
    }

    public int level() {
        return 1;
    }

    public String group() {
        return "文件";
    }

    public String run(ToolCtx c, String arg, String body) throws Exception {
        File f = c.path(arg);
        if (f == null) return "[工具结果 · STAT]\n路径不合法：" + arg;
        if (!f.exists()) return "[工具结果 · STAT]\n不存在：" + arg;

        SimpleDateFormat fmt = new SimpleDateFormat("yyyy-MM-dd HH:mm:ss", Locale.CHINA);

        if (f.isDirectory()) {
            // 以前固定只递归 4 层：src/a/b/c/d 里的文件不计入，报出来的大小和文件数是错的。
            // 现在层数跟着设置走（默认 8），够覆盖常见工程结构。
            int depth = 8;
            if (c.prefs != null) {
                int d = c.prefs.i(Prefs.K_STAT_DEPTH, 0);
                if (d > 0) depth = d;
            }
            java.util.List<File> all = c.files(depth);
            long sum = 0;
            int n = 0;
            String base = f.getCanonicalPath();
            for (File x : all) {
                String xp = x.getCanonicalPath();
                // 前缀比较必须带分隔符：只看 startsWith，统计 src 目录时会把 src2 里的文件也算进来
                if (xp.equals(base) || xp.startsWith(base + File.separator)) {
                    sum += x.length();
                    n++;
                }
            }
            return "[工具结果 · STAT " + arg + "]\n目录\n"
                    + "文件数：" + n + "\n"
                    + "总大小：" + human(sum) + "（" + sum + " 字节）\n"
                    + "修改时间：" + fmt.format(new Date(f.lastModified()));
        }

        StringBuilder sb = new StringBuilder("[工具结果 · STAT " + arg + "]\n");
        sb.append("大小：").append(human(f.length())).append("（").append(f.length()).append(" 字节）\n");
        sb.append("修改时间：").append(fmt.format(new Date(f.lastModified()))).append('\n');

        String text = f.length() <= 8L * 1024 * 1024 ? ToolCtx.readText(f) : null;
        if (text != null && text.indexOf('\u0000') < 0) {
            int lines = text.length() == 0 ? 0 : text.split("\n", -1).length;
            sb.append("行数：").append(lines).append('\n');
            sb.append("字符数：").append(text.length()).append('\n');
        } else {
            sb.append("行数：（不是文本文件，不统计）\n");
        }

        if (f.length() <= 64L * 1024 * 1024) {
            sb.append("校验值：").append(sha256(f)).append('\n');
        } else {
            sb.append("校验值：（文件超过 64 兆，跳过计算）\n");
        }
        return sb.toString();
    }

    private static String sha256(File f) {
        try {
            MessageDigest md = MessageDigest.getInstance("SHA-256");
            FileInputStream in = new FileInputStream(f);
            try {
                byte[] buf = new byte[65536];
                int n;
                while ((n = in.read(buf)) > 0) md.update(buf, 0, n);
            } finally {
                in.close();
            }
            byte[] d = md.digest();
            StringBuilder sb = new StringBuilder();
            for (byte b : d) sb.append(String.format("%02x", b));
            return sb.toString();
        } catch (Throwable t) {
            return "计算失败：" + t.getMessage();
        }
    }

    private static String human(long b) {
        if (b < 1024) return b + " 字节";
        if (b < 1048576) return String.format(Locale.US, "%.1f KB", b / 1024.0);
        return String.format(Locale.US, "%.1f MB", b / 1048576.0);
    }
}
