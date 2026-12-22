package com.codeagent.local.tool;

import java.io.File;

/**
 * 工作区路径校验：把模型给的相对路径落到真实文件，并且保证跑不出工作区。
 *
 * 单独拎成纯 Java 类（不碰任何安卓 API），因为它守的是安全边界——
 * 这种代码必须在电脑上能直接跑测试，而不是装到手机上再试。
 */
public class SafePath {

    /** 解析成功返回真实文件；任何可疑写法（..、盘符、绝对路径、符号越界）一律返回 null。 */
    public static File resolve(File base, String rel) {
        if (base == null || rel == null) return null;
        String s = rel.trim().replace('\\', '/');
        while (s.startsWith("/")) s = s.substring(1);
        if (s.length() == 0) return null;
        if (s.contains("..") || s.contains(":")) return null;
        File f = new File(base, s);
        try {
            String bs = base.getCanonicalPath();
            String p = f.getCanonicalPath();
            if (!p.equals(bs) && !p.startsWith(bs + File.separator)) return null;
        } catch (Throwable t) {
            return null;
        }
        return f;
    }

    /** 真实文件 → 工作区相对路径；不在工作区里就只给文件名。 */
    public static String rel(File base, File f) {
        if (base == null || f == null) return "";
        try {
            String bs = base.getCanonicalPath();
            String p = f.getCanonicalPath();
            if (p.equals(bs)) return ".";
            if (p.startsWith(bs + File.separator)) return p.substring(bs.length() + 1).replace('\\', '/');
        } catch (Throwable ignored) {
        }
        return f.getName();
    }
}
