package com.codeagent.local.tool;

import com.codeagent.local.*;

import org.json.JSONObject;

import java.io.File;
import java.io.FileInputStream;
import java.io.FileOutputStream;
import java.io.InputStream;
import java.io.OutputStream;

/**
 * 移动 / 改名。目标已存在时默认不覆盖，避免手一滑把别的文件顶掉。
 */
public class ToolMove implements Tool {

    public String name() {
        return "MOVE";
    }

    public String help() {
        return "<<MOVE: 源 -> 目标>> 移动或改名，例如 <<MOVE: a.py -> src/a.py>>；"
                + "要覆盖已有文件写成 <<MOVE: a.py -> b.py force>>";
    }

    public int level() {
        return 2;
    }

    public String group() {
        return "文件";
    }

    public String run(ToolCtx c, String arg, String body) throws Exception {
        String a = arg == null ? "" : arg.trim();
        if (a.length() == 0) return "[工具结果 · MOVE]\n写法：<<MOVE: 源 -> 目标>>";

        boolean force = false;
        if (a.toLowerCase(java.util.Locale.US).endsWith(" force")) {
            force = true;
            a = a.substring(0, a.length() - 6).trim();
        }
        String from, to;
        int arrow = a.indexOf("->");
        if (arrow > 0) {
            from = a.substring(0, arrow).trim();
            to = a.substring(arrow + 2).trim();
        } else {
            // 也接受 json 写法
            try {
                JSONObject o = Tools.json(a);
                from = o.optString("from", "");
                to = o.optString("to", "");
                force = force || o.optBoolean("force", false);
            } catch (Throwable t) {
                return "[工具结果 · MOVE]\n看不出源和目标，写法：<<MOVE: 源 -> 目标>>";
            }
        }
        if (from.length() == 0 || to.length() == 0) {
            return "[工具结果 · MOVE]\n源或目标为空，写法：<<MOVE: 源 -> 目标>>";
        }

        File s = c.path(from);
        File d = c.path(to);
        if (s == null || d == null) return "[工具结果 · MOVE]\n路径不合法（不能带 .. 或盘符）。";
        if (!s.exists()) return "[工具结果 · MOVE]\n源不存在：" + from;
        if (d.exists() && !force) {
            return "[工具结果 · MOVE 未执行]\n目标已存在：" + to + "\n换个名字，或在末尾加 force 表示覆盖。";
        }
        File p = d.getParentFile();
        if (p != null && !p.exists() && !p.mkdirs()) {
            return "[工具结果 · MOVE]\n建不了目标目录：" + c.rel(p);
        }

        // 覆盖时先把旧目标改名留底，出事能还原；直接删就再也救不回来了
        File bak = null;
        if (d.exists() && force) {
            bak = new File(d.getParentFile(), d.getName() + ".bak");
            if (bak.exists() && !deleteTree(bak)) {
                return "[工具结果 · MOVE 未执行]\n临时备份名被占用且删不掉：" + c.rel(bak);
            }
            if (!d.renameTo(bak)) return "[工具结果 · MOVE 未执行]\n目标存在且挪不动，已中止：" + to;
        }

        if (s.renameTo(d)) {
            if (bak != null) deleteTree(bak);
            return "[工具结果 · MOVE]\n已移动：" + from + " -> " + to;
        }

        // 跨分区 renameTo 会失败，退回复制再删
        if (!copy(s, d)) {
            if (bak != null) {
                deleteTree(d);
                bak.renameTo(d);
            }
            return "[工具结果 · MOVE]\n移动失败（复制不过去），目标已还原：" + from;
        }
        boolean srcGone = deleteTree(s);
        if (bak != null) deleteTree(bak);
        if (!srcGone) {
            return "[工具结果 · MOVE]\n已复制到 " + to + "，但源文件删不掉（" + c.rel(s) + "）：现在两份都在，源文件要手动清。";
        }
        return "[工具结果 · MOVE]\n已移动（走复制方式）：" + from + " -> " + to;
    }

    private static boolean copy(File s, File d) {
        try {
            if (s.isDirectory()) {
                if (!d.mkdirs()) return false;
                File[] kids = s.listFiles();
                if (kids != null) for (File k : kids) if (!copy(k, new File(d, k.getName()))) return false;
                return true;
            }
            InputStream in = new FileInputStream(s);
            OutputStream out = new FileOutputStream(d);
            try {
                byte[] buf = new byte[65536];
                int n;
                while ((n = in.read(buf)) > 0) out.write(buf, 0, n);
            } finally {
                in.close();
                out.close();
            }
            return true;
        } catch (Throwable t) {
            return false;
        }
    }

    static boolean deleteTree(File f) {
        if (f == null) return false;
        if (f.isDirectory()) {
            File[] kids = f.listFiles();
            if (kids != null) for (File k : kids) deleteTree(k);
        }
        return f.delete();
    }
}
