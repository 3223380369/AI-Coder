package com.codeagent.local.tool;

import com.codeagent.local.*;

import java.io.File;
import java.util.List;
import java.util.regex.Pattern;

/**
 * 按名字找文件：支持 *.py、a/*.java、**\/*.md 这类通配写法，也可只给关键词按包含匹配。
 */
public class ToolFind implements Tool {

    public String name() {
        return "FIND";
    }

    public String help() {
        return "<<FIND: 文件名通配>> 按名字找工作区文件，例如 <<FIND: *.py>>、<<FIND: src/*.java>>；"
                + "要在指定子目录里找就写 <<FIND: *.py in src>>";
    }

    public int level() {
        return 1;
    }

    public String group() {
        return "文件";
    }

    public String run(ToolCtx c, String arg, String body) throws Exception {
        String q = arg == null ? "" : arg.trim();
        if (q.length() == 0) return "[工具结果 · FIND]\n要给出要找的名字，例如 <<FIND: *.py>>";

        String dir = "";
        int at = q.toLowerCase(java.util.Locale.US).lastIndexOf(" in ");
        if (at > 0) {
            dir = q.substring(at + 4).trim();
            q = q.substring(0, at).trim();
        }

        File base = dir.length() == 0 ? c.root() : c.path(dir);
        if (base == null || !base.isDirectory()) {
            return "[工具结果 · FIND]\n目录不存在：" + dir + "\n先用 LIST 看工作区结构。";
        }

        boolean wild = q.indexOf('*') >= 0 || q.indexOf('?') >= 0;
        Pattern p = wild ? Tools.glob(q) : null;
        String needle = q.toLowerCase(java.util.Locale.US);

        List<File> all = c.files(14);
        StringBuilder sb = new StringBuilder();
        int n = 0;
        String basePath = base.getCanonicalPath();
        for (File f : all) {
            String pth;
            try {
                pth = f.getCanonicalPath();
            } catch (Throwable t) {
                continue;
            }
            // 前缀比较必须带上分隔符：只看 startsWith，工作区里的 src 目录会把 src2 的文件也算进来
            if (!pth.equals(basePath) && !pth.startsWith(basePath + File.separator)) continue;
            String rel = c.rel(f);
            String name = f.getName();
            boolean hit = p != null ? (p.matcher(name).matches() || p.matcher(rel).matches())
                    : name.toLowerCase(java.util.Locale.US).contains(needle);
            if (!hit) continue;
            if (n < 200) {
                sb.append("· ").append(rel).append("（").append(human(f.length())).append("）\n");
            }
            n++;
        }
        if (n == 0) {
            return "[工具结果 · FIND " + arg + "]\n没有找到匹配的文件。可以放宽条件，比如只写 <<FIND: "
                    + q.replace("*", "") + ">>。";
        }
        return "[工具结果 · FIND " + arg + "]\n共 " + n + " 个" + (n > 200 ? "（只列前 200）" : "") + "：\n"
                + sb + "需要看内容用 READ，找哪段代码在哪用 GREP。";
    }

    private static String human(long b) {
        if (b < 1024) return b + " 字节";
        if (b < 1048576) return (b / 1024) + " KB";
        return (b / 1048576) + " MB";
    }
}
