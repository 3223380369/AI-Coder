package com.codeagent.local;

import android.content.Context;

import java.io.File;
import java.io.FileOutputStream;
import java.io.InputStream;
import java.io.OutputStream;
import java.net.HttpURLConnection;
import java.net.URL;
import java.util.Locale;
import java.util.zip.GZIPInputStream;

/**
 * 完整发行底座（Ubuntu base）的下载、校验、解压、删除。
 *
 * 它是「可选加装」的一套根文件系统，放在 linux/rootfs-ubuntu，跟随包的精简底座（linux/rootfs）
 * 完全分开：装它、删它、切它，都不会动精简底座一个字节。
 *
 * 下载支持断点续传（服务器给 206 就接着写，给 200 就重来），中途失败可直接再点一次。
 * 解压后做真实校验：/bin/sh 或 /usr/bin/bash 必须在位，否则判失败并清掉半成品，不留"看起来装好了其实不能用"的局面。
 */
public class BaseRoot {

    public static final String DIR_NAME = "rootfs-ubuntu";
    public static final String URL_DEFAULT =
            "https://cdimage.ubuntu.com/ubuntu-base/releases/24.04/release/ubuntu-base-24.04.3-base-arm64.tar.gz";
    public static final String URL_AMD64 =
            "https://cdimage.ubuntu.com/ubuntu-base/releases/24.04/release/ubuntu-base-24.04.3-base-amd64.tar.gz";

    /**
     * 按本机架构给默认下载地址：双 ABI 包里两套 proot 都带了，底座也得配对，
     * 否则在 x86_64 模拟器上下 arm64 的 Ubuntu 底座，解压完整套都跑不起来。
     */
    public static String defaultUrl() {
        try {
            String[] abis = android.os.Build.SUPPORTED_ABIS;
            String a = (abis != null && abis.length > 0 && abis[0] != null) ? abis[0] : "";
            if (a.startsWith("x86")) return URL_AMD64;
        } catch (Throwable ignored) {
        }
        return URL_DEFAULT;
    }

    /**
     * 把留下的下载地址纠正到本机架构。
     *
     * <p>2027-01-01 实测：x86_64 模拟器下到 arm64 的底座，解压后 bin/sh 的 ELF machine 是 0xb7，
     * proot 一启动就 signal 4（退出码 132），而界面上只甩出这句英文。地址里写的是哪个架构一眼能看出来，
     * 就别放着让它跑到错的一边。
     */
    public static String harmonize(String url) {
        String def = defaultUrl();
        if (url == null || url.trim().length() == 0) return def;
        String u = url.trim().toLowerCase(java.util.Locale.US);
        boolean wantAmd = def.toLowerCase(java.util.Locale.US).contains("amd64");
        boolean hasArm = u.contains("arm64") || u.contains("aarch64");
        boolean hasAmd = u.contains("amd64") || u.contains("x86_64");
        if (wantAmd && hasArm && !hasAmd) return def;
        if (!wantAmd && hasAmd && !hasArm) return def;
        return url.trim();
    }

    public interface Progress {
        /** stage：给用户看的中文阶段说明；total<=0 表示未知总长。 */
        void on(String stage, long done, long total);
    }

    public static File baseDir(Context c) {
        return new File(new File(c.getFilesDir(), "linux"), DIR_NAME);
    }

    public static File tarFile(Context c) {
        return new File(new File(c.getFilesDir(), "linux"), "ubuntu-base.tar.gz");
    }

    /** 目录看起来能用：有 shell、有 apt。切换与启动检查都用它，避免半成品被当成可用。 */
    public static boolean looksUsable(File dir) {
        if (dir == null || !dir.isDirectory()) return false;
        boolean sh = new File(dir, "bin/sh").exists()
                || new File(dir, "bin/bash").exists()
                || new File(dir, "usr/bin/bash").exists();
        boolean apt = new File(dir, "usr/bin/apt-get").exists()
                || new File(dir, "usr/bin/apt").exists();
        return sh && apt;
    }

    public static boolean installed(Context c) {
        return looksUsable(baseDir(c));
    }

    /** 给界面用的一行状态。 */
    public static String state(Context c) {
        File d = baseDir(c);
        if (!looksUsable(d)) return "未安装（点下面的按钮下载，首次约 30 兆）";
        return "已安装，占用 " + dirMb(d) + " MB";
    }

    public static long dirMb(File d) {
        long sum = 0;
        File[] fs = d.listFiles();
        if (fs == null) return 0;
        java.util.ArrayDeque<File> q = new java.util.ArrayDeque<File>();
        java.util.HashSet<String> seen = new java.util.HashSet<String>();
        for (File f : fs) q.add(f);
        // 底座里全是 proot 的软链接，有链接指回上层目录时这种遍历会永远跑不完。
        // 用真实路径去重，再兜一个总数上限，遇到异常目录也能收手。
        int guard = 0;
        while (!q.isEmpty()) {
            if (++guard > 200000) break;
            File f = q.poll();
            if (f.isDirectory()) {
                try {
                    if (!seen.add(f.getCanonicalPath())) continue;
                } catch (Throwable t) {
                    continue;
                }
                File[] kids = f.listFiles();
                if (kids != null) for (File k : kids) q.add(k);
            } else {
                sum += f.length();
            }
        }
        return Math.max(1, sum / 1048576);
    }

    /** 下载 + 解压 + 初始化。全程回调进度，失败抛异常，界面拿原话展示。 */
    public static void install(Context c, Progress p, String url) throws Exception {
        File dir = baseDir(c);
        File tar = tarFile(c);
        File parent = dir.getParentFile();
        if (parent != null && !parent.exists()) parent.mkdirs();

        // 磁盘空间：解压后大致是压缩包的 3 倍，留一倍余量。
        long free = parent == null ? Long.MAX_VALUE : parent.getUsableSpace();
        if (free < 300L * 1024 * 1024) {
            throw new Exception("存储空间不足：至少还要 300 MB 可用，现在只剩 " + (free / 1048576) + " MB");
        }

        download(c, tar, url == null || url.trim().length() == 0 ? defaultUrl() : url.trim(), p);

        if (p != null) p.on("正在解压（这一步最慢，别退出）…", -1, -1);
        // 不能"先删旧的再解新的"：解压中途失败（断网、空间不够、tar 坏）就把用户原来能用的底座
        // 一起弄没了。改成解到同级的临时目录，校验通过后再原子换位，失败只清临时目录。
        File staging = new File(parent, DIR_NAME + ".new");
        if (staging.exists()) deleteTree(staging);
        staging.mkdirs();
        InputStream in = new java.io.BufferedInputStream(new java.io.FileInputStream(tar), 65536);
        try {
            Sandbox.extractTarGz(in, staging);
        } finally {
            try {
                in.close();
            } catch (Throwable ignored) {
            }
        }
        Sandbox.chmodTree(staging);
        initRoot(staging);
        if (!looksUsable(staging)) {
            deleteTree(staging);
            throw new Exception("解压后没找到可用的 shell 或 apt，判为失败，已清掉这次的半成品（原有底座没动，可再试一次）");
        }
        // 校验通过才换位：旧目录改名留底 → 新的就位 → 删掉旧的
        File old = new File(parent, DIR_NAME + ".old");
        if (old.exists()) deleteTree(old);
        if (dir.exists() && !dir.renameTo(old)) {
            deleteTree(staging);
            throw new Exception("旧底座改名失败（可能有进程占着），这次不改动它，请稍后重试");
        }
        if (!staging.renameTo(dir)) {
            if (old.exists()) old.renameTo(dir);   // 换位失败就把旧的放回去
            deleteTree(staging);
            throw new Exception("新底座就位失败，已恢复原底座");
        }
        if (old.exists()) deleteTree(old);
        // 装好就删掉压缩包，省一份空间；下次重装再下。
        try {
            tar.delete();
        } catch (Throwable ignored) {
        }
        if (p != null) p.on("安装完成，占用 " + dirMb(dir) + " MB", 1, 1);
    }

    private static void download(Context c, File tar, String urlStr, Progress p) throws Exception {
        long have = tar.exists() ? tar.length() : 0;
        HttpURLConnection conn = null;
        try {
            URL u = new URL(urlStr);
            conn = (HttpURLConnection) u.openConnection();
            conn.setConnectTimeout(20000);
            conn.setReadTimeout(120000);
            conn.setRequestProperty("User-Agent", Util.UA);
            if (have > 0) conn.setRequestProperty("Range", "bytes=" + have + "-");
            int code = conn.getResponseCode();
            long total;
            boolean append;
            if (code == 206) {
                String cr = conn.getHeaderField("Content-Range");
                total = parseTotal(cr, have);
                // 服务器说「从 have 开始没内容了」：说明本地这份已经下全，只是还没解压。
                // 以前这种情况会拿到 0 字节然后判「下载不完整」，怎么点都装不上。
                if (total > 0 && have >= total) {
                    if (p != null) p.on("压缩包已完整（" + (have / 1048576) + " MB），直接解压", have, have);
                    return;
                }
                append = true;
            } else if (code == 416) {
                // 本地这份已经等于或超过服务器上的长度（上次下完没解压，再点一次就会拿到 416）。
                // 以前直接判「下载失败：服务器返回 416」，用户永远装不上。
                if (have > 10L * 1024 * 1024) {
                    if (p != null) p.on("压缩包已在本地（" + (have / 1048576) + " MB），直接解压", have, have);
                    return;
                }
                // 本地那份是坏的（比服务器还大），删掉重下
                tar.delete();
                throw new Exception("本地压缩包异常，已删除，请再点一次重新下载");
            } else if (code == 200) {
                have = 0;
                total = conn.getContentLength();
                append = false;
            } else {
                throw new Exception("下载失败：服务器返回 " + code);
            }
            InputStream in = conn.getInputStream();
            OutputStream os = new FileOutputStream(tar, append);
            long done = have;
            byte[] buf = new byte[65536];
            int k;
            long last = 0;
            try {
                while ((k = in.read(buf)) > 0) {
                    os.write(buf, 0, k);
                    done += k;
                    long now = System.currentTimeMillis();
                    if (p != null && now - last > 400) {
                        last = now;
                        p.on("正在下载…", done, total);
                    }
                }
                os.flush();
            } finally {
                try {
                    os.close();
                } catch (Throwable ignored) {
                }
                try {
                    in.close();
                } catch (Throwable ignored) {
                }
            }
            long size = tar.length();
            if (size < 10L * 1024 * 1024) {
                throw new Exception("下载不完整（只有 " + (size / 1048576) + " MB），再点一次会从断点接着下");
            }
            // 拿到服务器声明的总长就按它验收：断在 99% 的包大小也过 10MB 门槛，
            // 不比对总长会把它当完整包去解压，最后在 tar 里报一坨莫名其妙的错。
            if (total > 0 && size < total) {
                throw new Exception("下载没下完（" + (size / 1048576) + " / " + (total / 1048576)
                        + " MB），再点一次会从断点接着下");
            }
            if (p != null) p.on("下载完成", size, size);
        } finally {
            if (conn != null) conn.disconnect();
        }
    }

    private static long parseTotal(String contentRange, long fallback) {
        // 形如 bytes 1024-2048/3072
        try {
            int slash = contentRange == null ? -1 : contentRange.indexOf('/');
            if (slash < 0) return -1;
            String t = contentRange.substring(slash + 1).trim();
            if ("*".equals(t)) return -1;
            return Long.parseLong(t);
        } catch (Throwable e) {
            return fallback;
        }
    }

    /** 解压后要补的东西：DNS、软件源、必要的空目录、hosts。 */
    private static void initRoot(File dir) throws Exception {
        writeResolv(dir);
        writeFile(new File(dir, "etc/hosts"), "127.0.0.1 localhost\n");
        File etc = new File(dir, "etc");
        etc.mkdirs();
        new File(dir, "dev").mkdirs();
        new File(dir, "proc").mkdirs();
        new File(dir, "sys").mkdirs();
        new File(dir, "tmp").mkdirs();
        new File(dir, "root").mkdirs();
        new File(dir, "workspace").mkdirs();
        // 24.04 的 base 用 deb822 格式（ubuntu.sources）；这里统一改写成传统源，兼容性最好。
        File deb822 = new File(dir, "etc/apt/sources.list.d/ubuntu.sources");
        if (deb822.exists()) deb822.delete();
        writeAptSources(dir, false);
        File profile = new File(dir, "etc/profile");
        writeFile(profile, "export PATH=/usr/local/sbin:/usr/local/bin:/usr/sbin:/usr/bin:/sbin:/bin\n"
                + "export HOME=/root\n");
        File marker = new File(dir, ".ok3");
        writeFile(marker, "ok");
    }

    /** 本机是不是 x86（模拟器 / 少数平板）。x86 必须用 archive.ubuntu.com，ports 上没有 amd64 索引。 */
    public static boolean isX86() {
        try {
            String[] abis = android.os.Build.SUPPORTED_ABIS;
            String a = (abis != null && abis.length > 0 && abis[0] != null) ? abis[0] : "";
            return a.startsWith("x86");
        } catch (Throwable t) {
            return false;
        }
    }

    /**
     * 写 apt 源。这里以前是写死 ports.ubuntu.com/ubuntu-ports 的，两个坑：
     * 1）端口站只有 arm 系（arm64/armhf/riscv64），x86 上 apt-get update 全 404，
     *    接着 apt-get install python3 就报 "Unable to locate package python3"——看起来像"装不了 python3"，
     *    实际是源地址和架构不匹配；
     * 2）ports.ubuntu.com 在国内直连慢，30 秒超时是常态，用户会以为卡死。
     * 所以默认走国内镜像（arm 用 ubuntu-ports，x86 用 ubuntu），失败再由调用方切官方源兜底。
     */
    public static void writeAptSources(File dir, boolean officialFallback) throws Exception {
        boolean x86 = isX86();
        String host;
        if (officialFallback) {
            host = x86 ? "http://archive.ubuntu.com/ubuntu" : "http://ports.ubuntu.com/ubuntu-ports";
        } else {
            host = x86 ? "http://mirrors.aliyun.com/ubuntu" : "http://mirrors.aliyun.com/ubuntu-ports";
        }
        File f = new File(dir, "etc/apt/sources.list");
        writeFile(f, "deb " + host + " noble main restricted universe multiverse\n"
                + "deb " + host + " noble-updates main restricted universe multiverse\n"
                + "deb " + host + " noble-security main restricted universe multiverse\n");
        // 源文件换过，apt 的缓存索引必须作废，否则还会拿旧源的结果
        deleteTree(new File(dir, "var/lib/apt/lists"));
        new File(dir, "var/lib/apt/lists/partial").mkdirs();
        new File(dir, "var/cache/apt/archives/partial").mkdirs();
    }

    /** DNS：24.04 的 base 里 resolv.conf 是指向 /run/systemd/... 的符号链接，直接写会写到不存在的位置，先删链接。 */
    public static void writeResolv(File dir) throws Exception {
        File resolv = new File(dir, "etc/resolv.conf");
        try {
            if (resolv.exists() || isLink(resolv)) {
                if (isLink(resolv) || !resolv.isFile()) resolv.delete();
            }
        } catch (Throwable ignored) {
        }
        new File(dir, "etc").mkdirs();
        writeFile(resolv, "nameserver 223.5.5.5\nnameserver 119.29.29.29\n");
    }

    /** 是不是符号链接（用系统调用直接问，避免跟进去）。 */
    public static boolean isLink(File f) {
        try {
            android.system.StructStat st = android.system.Os.lstat(f.getAbsolutePath());
            return (st.st_mode & 0xF000) == 0xA000;
        } catch (Throwable t) {
            return false;
        }
    }

    public static void remove(Context c) {
        File dir = baseDir(c);
        if (dir.exists()) deleteTree(dir);
        File tar = tarFile(c);
        if (tar.exists()) tar.delete();
    }

    private static void writeFile(File f, String content) throws Exception {
        File p = f.getParentFile();
        if (p != null && !p.exists()) p.mkdirs();
        if (f.exists() && f.isDirectory()) deleteTree(f);
        OutputStream os = new FileOutputStream(f);
        try {
            os.write(content.getBytes("UTF-8"));
        } finally {
            os.close();
        }
    }

    /** 递归删除：先删子项再删自己，符号链接只删链接本身，不跟进去。 */
    public static void deleteTree(File f) {
        if (f == null) return;
        if (isLink(f)) {
            f.delete();
            return;
        }
        File[] kids = f.listFiles();
        if (kids != null) for (File k : kids) deleteTree(k);
        f.delete();
    }

    /** 体积格式化，界面直接用。 */
    public static String mb(long bytes) {
        if (bytes <= 0) return "0 MB";
        double v = bytes / 1048576.0;
        return String.format(Locale.US, "%.1f MB", v);
    }
}
