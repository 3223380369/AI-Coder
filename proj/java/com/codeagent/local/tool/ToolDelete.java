package com.codeagent.local.tool;

import com.codeagent.local.*;

import java.io.File;
import java.text.SimpleDateFormat;
import java.util.Date;
import java.util.Locale;

/**
 * 删除：不真删，移到工作区的回收站目录（.trash/时间戳_原路径），随时能找回来。
 *
 * 用户的文件不该被一句命令永久抹掉。真要彻底清，用户自己去文件管理里删回收站。
 */
public class ToolDelete implements Tool {

    public String name() {
        return "DEL";
    }

    public String help() {
        return "<<DEL: 相对路径>> 删除文件（移到 .trash 回收站，可找回）；删整个目录要写 "
                + "<<DEL: 目录 recursive>>";
    }

    public int level() {
        return 2;
    }

    public String group() {
        return "文件";
    }

    public String run(ToolCtx c, String arg, String body) throws Exception {
        String a = arg == null ? "" : arg.trim();
        boolean recursive = false;
        if (a.toLowerCase(java.util.Locale.US).endsWith(" recursive")) {
            recursive = true;
            a = a.substring(0, a.length() - 10).trim();
        }
        if (a.length() == 0) return "[工具结果 · DEL]\n要给路径，写法：<<DEL: demo.py>>";

        File f = c.path(a);
        if (f == null) return "[工具结果 · DEL]\n路径不合法（不能带 .. 或盘符）。";
        if (!f.exists()) return "[工具结果 · DEL]\n不存在：" + a;
        if (f.getCanonicalPath().equals(c.root().getCanonicalPath())) {
            return "[工具结果 · DEL]\n不能删工作区根目录。";
        }
        if (f.isDirectory() && !recursive) {
            int n = 0;
            File[] kids = f.listFiles();
            if (kids != null) n = kids.length;
            return "[工具结果 · DEL 未执行]\n" + a + " 是个目录，里面有 " + n
                    + " 项。确认要整个删掉，写成 <<DEL: " + a + " recursive>>。";
        }

        File trash = new File(c.root(), ".trash");
        if (!trash.exists()) trash.mkdirs();
        String stamp = new SimpleDateFormat("MMdd-HHmmss", Locale.US).format(new Date());
        String name = f.getName();
        File dest = new File(trash, stamp + "_" + name);
        int i = 1;
        while (dest.exists()) {
            dest = new File(trash, stamp + "_" + (i++) + "_" + name);
        }

        if (!f.renameTo(dest)) {
            // 绝不退化成真删：搬不进回收站就明说，让用户自己决定
            return "[工具结果 · DEL 未执行]\n移不进回收站（可能正被别的程序占用）：" + a
                    + "\n文件没动过。可以让用户先关掉打开它的程序再试。";
        }
        return "[工具结果 · DEL " + a + "]\n已移到回收站：.trash/" + dest.getName()
                + "\n需要恢复就说一声，我把它移回原位。";
    }
}
