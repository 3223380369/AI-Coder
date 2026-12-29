package com.codeagent.local;

import android.content.Context;
import android.net.Uri;

import java.io.File;
import java.io.FileInputStream;
import java.io.FileOutputStream;
import java.io.InputStream;
import java.io.OutputStream;
import java.util.zip.ZipEntry;
import java.util.zip.ZipInputStream;
import java.util.zip.ZipOutputStream;

/**
 * 备份/恢复：把「配置 + 会话 + 模型清单」打成一个 zip，换机或重装后能一键拉回来。
 * 模型权重太大（几个 G）不打包，只导出清单（名字/体积），恢复后按清单提示缺哪些。
 */
public class Backup {

    public static String exportZip(Context ctx, Uri uri) {
        File prefs = new File(ctx.getFilesDir().getParent(), "shared_prefs/codeagent.xml");
        File chat = new File(ctx.getFilesDir(), "chat.json");
        StringBuilder info = new StringBuilder();
        info.append("AI码匠 备份\n");
        info.append("时间：").append(new java.util.Date()).append("\n");
        info.append("包名：").append(ctx.getPackageName()).append("\n\n[模型清单]\n");
        File models = new File(ctx.getFilesDir(), "models");
        File[] fs = models.listFiles();
        if (fs != null) {
            java.util.Arrays.sort(fs, new java.util.Comparator<File>() {
                public int compare(File a, File b) {
                    return a.getName().compareToIgnoreCase(b.getName());
                }
            });
            for (File f : fs) info.append(f.getName()).append("  ").append(f.length()).append("B\n");
        }
        try {
            OutputStream os = ctx.getContentResolver().openOutputStream(uri);
            if (os == null) return "导出失败：无法写入目标文件";
            ZipOutputStream z = new ZipOutputStream(os);
            put(z, "info.txt", info.toString().getBytes("UTF-8"));
            if (prefs.exists()) put(z, "prefs.xml", readAll(prefs));
            if (chat.exists()) put(z, "chat.json", readAll(chat));
            // 多会话：把整个 sessions 目录一起打包，换机后每个历史对话都还在
            File sessDir = new File(ctx.getFilesDir(), "sessions");
            File[] ss = sessDir.listFiles();
            int nSess = 0;
            if (ss != null) {
                for (File s : ss) {
                    if (!s.isFile() || s.length() <= 2) continue;
                    put(z, "sessions/" + s.getName(), readAll(s));
                    nSess++;
                }
            }
            // 记忆、知识库索引、工作区与文档：换机后这些才是"这个应用认识我"的部分。
            // 以前只备份配置和会话，换台手机等于全部忘光，用户还得自己把文档重新放进来。
            String[] extra = {"mem_long.txt", "mem_short.txt", "kb_meta.txt", "kb.bin"};
            int nExtra = 0;
            for (String nm : extra) {
                File f = new File(ctx.getFilesDir(), nm);
                if (!f.isFile() || f.length() <= 0) continue;
                // 索引可能几百兆，超过 32M 就不进包，恢复后让用户点一次重建
                if ("kb.bin".equals(nm) && f.length() > 32L * 1024 * 1024) continue;
                put(z, nm, readAll(f));
                nExtra++;
            }
            int nDocs = 0;
            // 工作区和文档目录都可能有子目录，只打第一层的话换机就丢内容
            long[] budget = {0L};
            int[] cnt = {0};
            for (String sub : new String[]{"workspace", "docs"}) {
                putDir(z, new File(ctx.getFilesDir(), sub), sub + "/", budget, cnt);
            }
            nDocs = cnt[0];
            z.finish();
            z.close();
            return "已导出：" + (prefs.exists() ? "配置 " : "") + (chat.exists() ? "会话 " : "")
                    + (nSess > 0 ? "多会话 " + nSess + " 份 " : "")
                    + (nExtra > 0 ? "记忆与索引 " + nExtra + " 项 " : "")
                    + (nDocs > 0 ? "文档 " + nDocs + " 个 " : "")
                    + "模型清单 " + (fs == null ? 0 : fs.length) + " 项\n" + info;
        } catch (Throwable t) {
            return "导出失败：" + t;
        }
    }

    /** 返回说明文字；prefs 写入后需要重启 App 才生效（内存里的 SharedPreferences 会覆盖文件）。 */
    public static String importZip(Context ctx, Uri uri) {
        int nPrefs = 0, nChat = 0, nSess = 0, nExtra = 0, nDocs = 0;
        try {
            InputStream is = ctx.getContentResolver().openInputStream(uri);
            if (is == null) return "导入失败：读不到文件";
            ZipInputStream z = new ZipInputStream(is);
            ZipEntry e;
            while ((e = z.getNextEntry()) != null) {
                byte[] data = readZipEntry(z, 64 * 1024 * 1024);
                String name = e.getName() == null ? "" : e.getName();
                if ("prefs.xml".equals(name)) {
                    // 只接受真正的 SharedPreferences XML，避免坏包/脏包把配置写成乱码后打不开
                    String head = new String(data, 0, Math.min(data.length, 256), "UTF-8");
                    if (!head.trim().startsWith("<?xml") || head.indexOf("<map") < 0) {
                        return "导入失败：prefs.xml 不是有效的配置备份";
                    }
                    File prefs = new File(ctx.getFilesDir().getParent(), "shared_prefs");
                    if (!prefs.exists()) prefs.mkdirs();
                    FileOutputStream fo = new FileOutputStream(new File(prefs, "codeagent.xml"));
                    fo.write(data);
                    fo.close();
                    nPrefs++;
                } else if ("chat.json".equals(name)) {
                    FileOutputStream fo = new FileOutputStream(new File(ctx.getFilesDir(), "chat.json"));
                    fo.write(data);
                    fo.close();
                    nChat++;
                } else if (name.startsWith("sessions/") && name.endsWith(".json")) {
                    // 只取文件名本身，防目录穿越（../../ 之类）写到 sessions 之外
                    String base = new File(name).getName();
                    if (!base.matches("[A-Za-z0-9_-]+\\.json")) continue;
                    File sd = new File(ctx.getFilesDir(), "sessions");
                    if (!sd.exists()) sd.mkdirs();
                    FileOutputStream fo = new FileOutputStream(new File(sd, base));
                    fo.write(data);
                    fo.close();
                    nSess++;
                } else if (name.matches("(mem_long|mem_short|kb_meta)\\.txt|kb\\.bin")) {
                    FileOutputStream fo = new FileOutputStream(new File(ctx.getFilesDir(), name));
                    fo.write(data);
                    fo.close();
                    nExtra++;
                } else if (name.startsWith("workspace/") || name.startsWith("docs/")) {
                    // 保留子目录层级（导出时是递归打的），但绝不接受往上跳：
                    // 原来只取最后一段文件名，子目录里的东西会被拍平到根上，同名文件互相覆盖。
                    String rel = name.replace('\\', '/');
                    if (rel.contains("..") || rel.startsWith("/")) continue;
                    String[] segs = rel.split("/");
                    if (segs.length < 2) continue;
                    boolean bad = false;
                    for (int i = 1; i < segs.length; i++) {
                        if (segs[i].length() == 0 || ".".equals(segs[i]) || "..".equals(segs[i])) {
                            bad = true;
                            break;
                        }
                    }
                    if (bad) continue;
                    File base = new File(ctx.getFilesDir(), segs[0]);
                    if (!base.exists()) base.mkdirs();
                    File target = new File(base, rel.substring(segs[0].length() + 1));
                    File parent = target.getParentFile();
                    if (parent != null && !parent.exists()) parent.mkdirs();
                    FileOutputStream fo = new FileOutputStream(target);
                    fo.write(data);
                    fo.close();
                    nDocs++;
                }
            }
            z.close();
            return "已恢复：配置 " + (nPrefs > 0 ? "✔" : "—") + " · 会话 " + (nChat > 0 ? "✔" : "—")
                    + (nSess > 0 ? " · 多会话 " + nSess + " 份 ✔" : "")
                    + (nExtra > 0 ? " · 记忆与索引 " + nExtra + " 项 ✔" : "")
                    + (nDocs > 0 ? " · 文档 " + nDocs + " 个 ✔" : "")
                    + "\n请完全退出 App 再打开，配置才会生效（模型文件不在备份里，需自行放回 files/models；"
                    + "知识库若没恢复索引，进设置点一次「重建索引」即可）。";
        } catch (Throwable t) {
            return "导入失败：" + t;
        }
    }

    private static byte[] readAll(File f) throws Exception {
        FileInputStream in = new FileInputStream(f);
        byte[] b = new byte[(int) f.length()];
        int off = 0;
        while (off < b.length) {
            int r = in.read(b, off, b.length - off);
            if (r <= 0) break;
            off += r;
        }
        in.close();
        return b;
    }

    private static byte[] readZipEntry(InputStream in, int maxBytes) throws Exception {
        java.io.ByteArrayOutputStream bo = new java.io.ByteArrayOutputStream();
        byte[] buf = new byte[8192];
        int r;
        while ((r = in.read(buf)) > 0) {
            bo.write(buf, 0, r);
            if (bo.size() > maxBytes) throw new java.io.IOException("备份条目超过 " + maxBytes + " 字节");
        }
        return bo.toByteArray();
    }

    private static void put(ZipOutputStream z, String name, byte[] data) throws Exception {
        z.putNextEntry(new ZipEntry(name));
        z.write(data);
        z.closeEntry();
    }

    /**
     * 递归打包一个目录。预算用数组传是因为要跨递归共享同一个累计值：
     * 单个文件超过 8MB 跳过，整块文档加起来超过 64MB 就停，避免备份包膨胀到没法传。
     */
    private static void putDir(ZipOutputStream z, File dir, String prefix,
                               long[] budget, int[] counts) throws Exception {
        if (dir == null || !dir.isDirectory()) return;
        File[] fs = dir.listFiles();
        if (fs == null) return;
        java.util.Arrays.sort(fs, new java.util.Comparator<File>() {
            public int compare(File a, File b) {
                return a.getName().compareToIgnoreCase(b.getName());
            }
        });
        for (File f : fs) {
            if (f == null) continue;
            String nm = f.getName();
            if (nm.length() == 0 || nm.startsWith(".")) continue;
            if (f.isDirectory()) {
                putDir(z, f, prefix + nm + "/", budget, counts);
                continue;
            }
            if (!f.isFile()) continue;
            // 符号链接不跟：备份包里不要出现指向别处的条目
            if (BaseRoot.isLink(f)) continue;
            long len = f.length();
            if (len <= 0 || len > 8L * 1024 * 1024) continue;
            if (budget[0] + len > 64L * 1024 * 1024) return;
            put(z, prefix + nm, readAll(f));
            budget[0] += len;
            counts[0]++;
        }
    }
}
