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
            z.finish();
            z.close();
            return "已导出：" + (prefs.exists() ? "配置 " : "") + (chat.exists() ? "会话 " : "")
                    + (nSess > 0 ? "多会话 " + nSess + " 份 " : "")
                    + "模型清单 " + (fs == null ? 0 : fs.length) + " 项\n" + info;
        } catch (Throwable t) {
            return "导出失败：" + t;
        }
    }

    /** 返回说明文字；prefs 写入后需要重启 App 才生效（内存里的 SharedPreferences 会覆盖文件）。 */
    public static String importZip(Context ctx, Uri uri) {
        int nPrefs = 0, nChat = 0, nSess = 0;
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
                }
            }
            z.close();
            return "已恢复：配置 " + (nPrefs > 0 ? "✔" : "—") + " · 会话 " + (nChat > 0 ? "✔" : "—")
                    + (nSess > 0 ? " · 多会话 " + nSess + " 份 ✔" : "")
                    + "\n请完全退出 App 再打开，配置才会生效（模型文件不在备份里，需自行放回 files/models）。";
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
}
