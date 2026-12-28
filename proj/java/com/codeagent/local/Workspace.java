package com.codeagent.local;

import android.content.Context;

import java.io.File;

/** 手机本地代码工作区（App 私有目录，无需存储权限）。 */
public class Workspace {

    private final File dir;

    public Workspace(Context c) {
        dir = new File(c.getFilesDir(), "workspace");
        if (!dir.exists()) dir.mkdirs();
        File readme = new File(dir, "README.md");
        if (!readme.exists()) {
            Util.writeText(readme, "# 我的工作区\n\n这里是你和 AI 共享的代码目录。\n\n"
                    + "- 在「代码」页新建、编辑、保存文件\n"
                    + "- 在「对话」页让 AI 读文件（READ）或写文件（WRITE）\n");
        }
        File demo = new File(dir, "demo.py");
        if (!demo.exists()) {
            Util.writeText(demo, "def fib(n: int) -> list:\n"
                    + "    a, b = 0, 1\n"
                    + "    out = []\n"
                    + "    for _ in range(n):\n"
                    + "        out.append(a)\n"
                    + "        a, b = b, a + b\n"
                    + "    return out\n\n\n"
                    + "if __name__ == \"__main__\":\n"
                    + "    print(fib(10))\n");
        }
    }

    public File dir() {
        return dir;
    }

    /**
     * 解析工作区里的路径。以前一律 safeName 砍成扁平的单个文件名，
     * 于是 src/app.py 这种嵌套文件永远读不到、也跑不了（只剩 app.py 能中）。
     * 现在：先按真实相对路径找，找不到再按文件名在工作区里搜（只接受唯一命中）。
     * 依然禁止 .. 和盘符，所有结果必须落在工作区里。
     */
    public File resolve(String name) {
        if (name == null) return null;
        String rel = name.trim().replace('\\', '/');
        while (rel.startsWith("./")) rel = rel.substring(2);
        while (rel.startsWith("/")) rel = rel.substring(1);
        if (rel.length() == 0 || rel.contains("..") || rel.contains(":")) return null;
        File f = new File(dir, rel);
        if (f.exists()) {
            if (inside(f)) return f;
            return null;
        }
        // 相对路径没命中：退回扁平名（老行为，兼容只写文件名的用法）
        File flat = new File(dir, Util.safeName(rel));
        if (flat.isFile()) return flat;
        // 再按文件名在子目录里找一次：模型经常只说文件名，不说目录
        String base = Util.safeName(rel);
        File hit = findByName(dir, base, 0);
        if (hit != null) return hit;
        // 走到这里说明文件还不存在——这正是「新建 / 写入新文件」的情况。
        // 以前这里直接返回 null，于是 ws.writeText() 对任何新文件都写不进去：
        // AI 让写新文件、编辑器「新建文件」、自检写临时文件，全都报写入失败。
        // 现在给出一个合法落点（仍然必须在工作区里，防越界），由调用方决定创建。
        if (inside(f)) return f;
        File flatNew = new File(dir, base);
        return inside(flatNew) ? flatNew : null;
    }

    /** 结果必须还在工作区里（防软链/符号跳出去）。 */
    private boolean inside(File f) {
        try {
            String bs = dir.getCanonicalPath();
            String p = f.getCanonicalPath();
            return p.equals(bs) || p.startsWith(bs + File.separator);
        } catch (Throwable t) {
            return false;
        }
    }

    /** 按文件名递归找（最多 6 层），只接受唯一命中，多个同名文件不敢乱猜。 */
    private File findByName(File d, String fileName, int depth) {
        if (d == null || fileName == null || fileName.length() == 0 || depth > 6) return null;
        File[] fs = d.listFiles();
        if (fs == null) return null;
        File found = null;
        for (File f : fs) {
            if (f.isDirectory()) {
                String nm = f.getName();
                if (nm.equals(".git") || nm.equals("node_modules") || nm.equals(".trash")) continue;
                File sub = findByName(f, fileName, depth + 1);
                if (sub != null) {
                    if (found != null && !sub.equals(found)) return null; // 多个同名：不乱猜
                    found = sub;
                }
            } else if (fileName.equalsIgnoreCase(f.getName())) {
                if (found != null) return null;
                found = f;
            }
        }
        return found;
    }

    public String list() {
        File[] fs = dir.listFiles();
        if (fs == null || fs.length == 0) return "（工作区为空）";
        StringBuilder sb = new StringBuilder();
        java.util.Arrays.sort(fs, new java.util.Comparator<File>() {
            @Override
            public int compare(File a, File b) {
                return a.getName().compareToIgnoreCase(b.getName());
            }
        });
        for (File f : fs) {
            if (f.isDirectory()) continue;
            sb.append("- ").append(f.getName()).append("  (").append(Util.humanSize(f.length())).append(")\n");
        }
        return sb.toString().trim();
    }

    public String readText(String name) {
        File f = resolve(name);
        if (f == null) return "（文件名非法）";
        if (!f.exists()) return "（文件不存在：" + name + "）";
        return Util.readText(f);
    }

    public boolean writeText(String name, String content) {
        File f = resolve(name);
        if (f == null) return false;
        return Util.writeText(f, content);
    }

    public boolean delete(String name) {
        File f = resolve(name);
        return f != null && f.exists() && f.delete();
    }

    public String[] names() {
        // 以前只列根目录，子目录里的文件在编辑器里根本看不见（读得到也打不开）。
        // 现在递归列出相对路径，最多 6 层、最多 500 条，够用又不至于把界面拖死。
        java.util.ArrayList<String> out = new java.util.ArrayList<>();
        collectNames(dir, "", 0, out);
        java.util.Collections.sort(out, new java.util.Comparator<String>() {
            @Override
            public int compare(String a, String b) {
                return a.compareToIgnoreCase(b);
            }
        });
        return out.toArray(new String[0]);
    }

    private void collectNames(File d, String prefix, int depth, java.util.List<String> out) {
        if (d == null || depth > 6 || out.size() >= 500) return;
        File[] fs = d.listFiles();
        if (fs == null) return;
        for (File f : fs) {
            if (out.size() >= 500) return;
            String nm = f.getName();
            if (f.isDirectory()) {
                if (nm.equals(".git") || nm.equals("node_modules") || nm.equals(".trash")) continue;
                collectNames(f, prefix + nm + "/", depth + 1, out);
            } else {
                out.add(prefix + nm);
            }
        }
    }
}