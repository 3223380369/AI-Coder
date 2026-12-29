package com.codeagent.local.tool;

import com.codeagent.local.*;

import java.io.File;
import java.util.List;

/**
 * 按内容搜：给一个关键词（或 /正则/），把命中的文件、行号、那行内容列出来。
 * 找"这个函数在哪调用""这个字符串写在哪"就用它，比逐个 READ 快得多。
 */
public class ToolGrep implements Tool {

    public String name() {
        return "GREP";
    }

    public String help() {
        return "<<GREP: 关键词>> 在工区所有文本文件里搜内容，返回 文件:行号: 那行；"
                + "只搜某个目录写 <<GREP: 关键词 in src>>；要正则就把关键词写成 /正则/";
    }

    public int level() {
        return 1;
    }

    public String group() {
        return "文件";
    }

    public String run(ToolCtx c, String arg, String body) throws Exception {
        String q = arg == null ? "" : arg.trim();
        if (q.length() == 0) return "[工具结果 · GREP]\n要给一个关键词，例如 <<GREP: main>>";

        String dir = "";
        int at = q.toLowerCase(java.util.Locale.US).lastIndexOf(" in ");
        if (at > 0) {
            dir = q.substring(at + 4).trim();
            q = q.substring(0, at).trim();
        }
        if (q.length() == 0) return "[工具结果 · GREP]\n关键词为空。";

        java.util.regex.Pattern p;
        try {
            if (q.length() > 2 && q.startsWith("/") && q.endsWith("/")) {
                p = java.util.regex.Pattern.compile(q.substring(1, q.length() - 1),
                        java.util.regex.Pattern.CASE_INSENSITIVE);
            } else {
                p = java.util.regex.Pattern.compile(java.util.regex.Pattern.quote(q),
                        java.util.regex.Pattern.CASE_INSENSITIVE);
            }
        } catch (Throwable t) {
            return "[工具结果 · GREP]\n正则写得不对：" + t.getMessage();
        }

        File base = dir.length() == 0 ? c.root() : c.path(dir);
        if (base == null || !base.isDirectory()) return "[工具结果 · GREP]\n目录不存在：" + dir;

        String basePath = base.getCanonicalPath();
        List<File> all = c.files(14);
        StringBuilder sb = new StringBuilder();
        int files = 0, hits = 0;
        for (File f : all) {
            if (f.length() > 2L * 1024 * 1024) continue;
            String pth;
            try {
                pth = f.getCanonicalPath();
            } catch (Throwable t) {
                continue;
            }
            // 前缀匹配要带上分隔符，否则 /a/b 会把 /a/bc 也算进来
            if (!pth.equals(basePath) && !pth.startsWith(basePath + File.separator)) continue;
            String text = ToolCtx.readText(f);
            if (text == null || text.indexOf('\u0000') >= 0) continue;
            String[] lines = text.split("\n", -1);
            boolean fileHit = false;
            for (int i = 0; i < lines.length; i++) {
                if (!p.matcher(lines[i]).find()) continue;
                fileHit = true;
                hits++;
                if (hits <= 200) {
                    String ln = lines[i].trim();
                    if (ln.length() > 160) ln = ln.substring(0, 160) + "…";
                    sb.append(c.rel(f)).append(':').append(i + 1).append(": ").append(ln).append('\n');
                }
            }
            if (fileHit) files++;
            if (hits >= 400) break;
        }

        if (hits == 0) {
            return "[工具结果 · GREP " + q + "]\n没有命中。换个更短的关键词，或者确认文件真的在工作区里（用 LIST / FIND 看）。";
        }
        return "[工具结果 · GREP " + q + "]\n" + files + " 个文件里命中 " + hits + " 处"
                + (hits > 200 ? "（只列前 200）" : "") + "：\n" + sb;
    }
}
