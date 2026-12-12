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

    public File resolve(String name) {
        String n = Util.safeName(name);
        if (n.length() == 0) return null;
        return new File(dir, n);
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
        File[] fs = dir.listFiles();
        if (fs == null) return new String[0];
        java.util.ArrayList<String> out = new java.util.ArrayList<>();
        java.util.Arrays.sort(fs, new java.util.Comparator<File>() {
            @Override
            public int compare(File a, File b) {
                return a.getName().compareToIgnoreCase(b.getName());
            }
        });
        for (File f : fs) if (f.isFile()) out.add(f.getName());
        return out.toArray(new String[0]);
    }
}