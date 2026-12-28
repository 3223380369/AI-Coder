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

    /** 备份/恢复进行中的计数：切后台时要靠它挂前台服务，不然系统可能直接把这个进程回收掉。 */
    private static final java.util.concurrent.atomic.AtomicInteger ACTIVE =
            new java.util.concurrent.atomic.AtomicInteger();

    /** 是否正在导出或导入备份。 */
    public static boolean busy() {
        return ACTIVE.get() > 0;
    }

    public static String exportZip(Context ctx, Uri uri) {
        ACTIVE.incrementAndGet();
        try {
            return exportZipInner(ctx, uri);
        } finally {
            ACTIVE.decrementAndGet();
        }
    }

    public static String importZip(Context ctx, Uri uri) {
        ACTIVE.incrementAndGet();
        try {
            return importZipInner(ctx, uri);
        } finally {
            ACTIVE.decrementAndGet();
        }
    }

    private static String exportZipInner(Context ctx, Uri uri) {
        File prefs = new File(ctx.getFilesDir().getParent(), "shared_prefs/codeagent.xml");
        File chat = new File(ctx.getFilesDir(), "chat.json");
        StringBuilder info = new StringBuilder();
        info.append("AI码匠 备份\n");
        info.append("时间：").append(new java.util.Date()).append("\n");
        info.append("包名：").append(ctx.getPackageName()).append("\n\n[模型清单]\n");
        java.util.List<File> mfs = new java.util.ArrayList<File>();
        for (File md : ModelDir.all(ctx)) {
            File[] one = md.listFiles();
            if (one != null) java.util.Collections.addAll(mfs, one);
        }
        if (!mfs.isEmpty()) {
            java.util.Collections.sort(mfs, new java.util.Comparator<File>() {
                public int compare(File a, File b) {
                    return a.getName().compareToIgnoreCase(b.getName());
                }
            });
            for (File f : mfs) info.append(f.getName()).append("  ").append(f.length()).append("B\n");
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
                    + "模型清单 " + mfs.size() + " 项\n" + info;
        } catch (Throwable t) {
            return "导出失败：" + t;
        }
    }

    /**
     * 导入：先把 zip 全部解到暂存目录，整份校验通过后再逐项覆盖，覆盖时每份旧文件先挪到回滚目录。
     * 以前是「边读边直接写进正式位置」——包坏在中途、或某个条目写失败，用户的配置/会话就被
     * 改了一半，既不是新的也不是旧的，还退不回去。现在任何一步出错都会把已覆盖的还原。
     */
    private static String importZipInner(Context ctx, Uri uri) {
        int nPrefs = 0, nChat = 0, nSess = 0, nExtra = 0, nDocs = 0;
        File stage = new File(ctx.getFilesDir(), "backup_stage");
        File rollback = new File(ctx.getFilesDir(), "backup_rollback");
        try {
            BaseRoot.deleteTree(stage);
            BaseRoot.deleteTree(rollback);
            if (!stage.mkdirs() && !stage.isDirectory()) return "导入失败：建不了暂存目录";
            InputStream is = ctx.getContentResolver().openInputStream(uri);
            if (is == null) return "导入失败：读不到文件";
            ZipInputStream z = new ZipInputStream(is);
            ZipEntry e;
            long totalStaged = 0;
            boolean prefsOk = false;
            int skipped = 0;
            while ((e = z.getNextEntry()) != null) {
                String name = e.getName() == null ? "" : e.getName();
                String rel = safeRel(name);
                if (rel == null) {
                    skipped++;
                    continue;
                }
                File dst = new File(stage, rel);
                File par = dst.getParentFile();
                if (par != null && !par.exists()) par.mkdirs();
                // 边读边落盘，不把整份条目塞进内存：备份包里可能有几十兆的 kb.bin
                long n = writeEntry(z, dst, 64L * 1024 * 1024);
                if (n < 0) return "导入失败：条目 " + rel + " 超过 64MB 上限，包可能不正常";
                totalStaged += n;
                if (totalStaged > 512L * 1024 * 1024) return "导入失败：备份包解出来超过 512MB，已中止";
                if ("prefs.xml".equals(rel)) prefsOk = true;
            }
            z.close();
            if (!stage.exists()) return "导入失败：包里没有可恢复的内容";

            // 配置有效性检查放在覆盖之前：坏包不能把现有配置写废
            File stagedPrefs = new File(stage, "prefs.xml");
            if (stagedPrefs.exists()) {
                byte[] head = new byte[256];
                FileInputStream fi = new FileInputStream(stagedPrefs);
                int got;
                try {
                    got = fi.read(head);
                } finally {
                    fi.close();
                }
                String h = new String(head, 0, Math.max(0, got), "UTF-8").trim();
                if (!h.startsWith("<?xml") || h.indexOf("<map") < 0) {
                    return "导入失败：prefs.xml 不是有效的配置备份，现有数据未改动";
                }
            } else if (prefsOk) {
                return "导入失败：配置备份为空，现有数据未改动";
            }

            // 逐项覆盖：旧文件先挪进回滚目录，失败就从回滚目录搬回来
            java.util.List<String> applied = new java.util.ArrayList<String>();
            try {
                java.util.List<File> files = new java.util.ArrayList<File>();
                walk(stage, files);
                for (File f : files) {
                    String rel = relOf(stage, f);
                    if (rel.length() == 0 || "info.txt".equals(rel)) continue;
                    File target = targetOf(ctx, rel);
                    if (target == null) continue;
                    File par = target.getParentFile();
                    if (par != null && !par.exists()) par.mkdirs();
                    if (target.exists()) {
                        File bak = new File(rollback, rel);
                        File bp = bak.getParentFile();
                        if (bp != null && !bp.exists()) bp.mkdirs();
                        if (!copyFile(target, bak)) throw new Exception("备份旧文件失败：" + rel);
                    }
                    if (!copyFile(f, target)) throw new Exception("写入失败：" + rel);
                    applied.add(rel);
                    if ("prefs.xml".equals(rel)) nPrefs++;
                    else if ("chat.json".equals(rel)) nChat++;
                    else if (rel.startsWith("sessions/")) nSess++;
                    else if (rel.startsWith("workspace/") || rel.startsWith("docs/")) nDocs++;
                    else nExtra++;
                }
            } catch (Throwable t) {
                int back = 0;
                for (int i = applied.size() - 1; i >= 0; i--) {
                    String rel = applied.get(i);
                    File target = targetOf(ctx, rel);
                    File bak = new File(rollback, rel);
                    try {
                        if (bak.exists()) {
                            if (copyFile(bak, target)) back++;
                        } else if (target != null) {
                            target.delete();
                        }
                    } catch (Throwable ignored) {
                    }
                }
                App.append("debug_backup.txt", "[备份] 导入中途失败，已回滚 " + back + " 项：" + t);
                return "导入失败：" + t.getMessage() + "（已把写进去的 " + back + " 项还原成原来的文件）";
            }
            App.append("debug_backup.txt", "[备份] 导入成功，跳过 " + skipped + " 个不安全/无关条目");
            return "已恢复：配置 " + (nPrefs > 0 ? "✔" : "—") + " · 会话 " + (nChat > 0 ? "✔" : "—")
                    + (nSess > 0 ? " · 多会话 " + nSess + " 份 ✔" : "")
                    + (nExtra > 0 ? " · 记忆与索引 " + nExtra + " 项 ✔" : "")
                    + (nDocs > 0 ? " · 文档 " + nDocs + " 个 ✔" : "")
                    + (skipped > 0 ? "\n（另有 " + skipped + " 个路径不安全或不相干的条目已忽略）" : "")
                    + "\n请完全退出 App 再打开，配置才会生效（模型文件不在备份里，需自行放回 files/models；"
                    + "知识库若没恢复索引，进设置点一次「重建索引」即可）。";
        } catch (Throwable t) {
            return "导入失败：" + t;
        } finally {
            try {
                BaseRoot.deleteTree(stage);
                BaseRoot.deleteTree(rollback);
            } catch (Throwable ignored) {
            }
        }
    }

    /** 只接受这几种相对路径，其余（含 ../、绝对路径、未知目录）一律丢弃。 */
    private static String safeRel(String name) {
        if (name == null) return null;
        String rel = name.replace('\\', '/');
        if (rel.length() == 0 || rel.startsWith("/") || rel.contains("..")) return null;
        String[] segs = rel.split("/");
        for (String s : segs) {
            if (s.length() == 0 || ".".equals(s) || "..".equals(s)) return null;
        }
        if ("prefs.xml".equals(rel) || "chat.json".equals(rel) || "info.txt".equals(rel)) return rel;
        if (rel.matches("(mem_long|mem_short|kb_meta)\\.txt") || "kb.bin".equals(rel)) return rel;
        if (rel.matches("sessions/[A-Za-z0-9_-]+\\.json")) return rel;
        if (rel.startsWith("workspace/") || rel.startsWith("docs/")) return rel;
        return null;
    }

    /** 相对路径 → 真实落点；不认识的一律返回 null。 */
    private static File targetOf(Context ctx, String rel) {
        if ("prefs.xml".equals(rel)) {
            return new File(new File(ctx.getFilesDir().getParent(), "shared_prefs"), "codeagent.xml");
        }
        if (rel.startsWith("workspace/") || rel.startsWith("docs/")
                || rel.startsWith("sessions/") || rel.matches("(mem_long|mem_short|kb_meta)\\.txt")
                || "chat.json".equals(rel) || "kb.bin".equals(rel)) {
            return new File(ctx.getFilesDir(), rel);
        }
        return null;
    }

    private static void walk(File dir, java.util.List<File> out) {
        File[] fs = dir.listFiles();
        if (fs == null) return;
        for (File f : fs) {
            if (f.isDirectory()) walk(f, out);
            else out.add(f);
        }
    }

    private static String relOf(File root, File f) {
        String r = root.getAbsolutePath();
        String p = f.getAbsolutePath();
        if (!p.startsWith(r)) return f.getName();
        String rel = p.substring(r.length());
        if (rel.startsWith(File.separator)) rel = rel.substring(1);
        return rel.replace(File.separatorChar, '/');
    }

    /** 把 zip 里的当前条目录到文件，返回字节数；超过上限返回 -1。 */
    private static long writeEntry(InputStream in, File dst, long maxBytes) throws Exception {
        FileOutputStream fo = new FileOutputStream(dst);
        long n = 0;
        try {
            byte[] buf = new byte[65536];
            int r;
            while ((r = in.read(buf)) > 0) {
                n += r;
                if (n > maxBytes) {
                    return -1;
                }
                fo.write(buf, 0, r);
            }
        } finally {
            fo.close();
        }
        return n;
    }

    private static boolean copyFile(File src, File dst) {
        FileInputStream in = null;
        FileOutputStream out = null;
        try {
            in = new FileInputStream(src);
            out = new FileOutputStream(dst);
            byte[] buf = new byte[65536];
            int n;
            while ((n = in.read(buf)) > 0) out.write(buf, 0, n);
            out.flush();
            return true;
        } catch (Throwable t) {
            return false;
        } finally {
            try {
                if (in != null) in.close();
            } catch (Throwable ignored) {
            }
            try {
                if (out != null) out.close();
            } catch (Throwable ignored) {
            }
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
