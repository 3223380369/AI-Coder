package com.codeagent.local;

import android.content.Context;

import java.io.BufferedReader;
import java.io.File;
import java.io.FileInputStream;
import java.io.FileOutputStream;
import java.io.InputStream;
import java.io.InputStreamReader;
import java.io.OutputStream;
import java.util.ArrayList;
import java.util.List;
import java.util.Locale;
import java.util.zip.GZIPInputStream;

/**
 * PRoot + Alpine 沙箱：APK 自带一套完整的 Linux 用户态，未 root 也能跑 sh / python3 / apk。
 * proot 作为 libproot_exec.so 打进 nativeLibraryDir（Android 10+ 只有这里有执行权限）。
 */
public class Sandbox {

    private static final String ROOT_DIR = "linux";

    private final Context ctx;
    private final File base;
    private volatile File root;
    private final File tmp;
    private volatile boolean ready = false;
    private volatile String state = "未初始化";
    private volatile boolean failed = false;
    /**
     * 沙箱引擎自带的快速通道：开着 seccomp 时，绝大多数系统调用直接进内核，只拦需要翻译的
     * （路径、网络地址）；关掉以后每个调用都要走一遍完整翻译，文件操作能慢到几十倍。
     * 所以默认开着，只有在真机上撞到「Bad system call」这类硬崩时才自动降级并记住。
     */
    private static volatile boolean seccompBroken = false;

    public Sandbox(Context c) {
        this.ctx = c.getApplicationContext();
        this.base = new File(ctx.getFilesDir(), ROOT_DIR);
        this.root = pickRoot();
        this.tmp = new File(base, "tmp");
    }

    /**
     * 当前该用哪套底座：默认精简版（安装包自带），用户装了完整发行底座并切换过去才用那套。
     * 完整底座目录不完整时一律回落精简版，绝不让「切过去结果全废」发生。
     */
    private File pickRoot() {
        File alpine = new File(base, "rootfs");
        try {
            Prefs p = new Prefs(ctx);
            if ("ubuntu".equals(p.str(Prefs.K_SB_ROOT, "alpine"))) {
                File u = new File(base, BaseRoot.DIR_NAME);
                if (BaseRoot.looksUsable(u)) return u;
            }
        } catch (Throwable ignored) {
        }
        return alpine;
    }

    /** 设置改了底座（或在两套之间切换）时，实例状态要跟着刷新，不能拿着旧目录跑。 */
    private void syncRoot() {
        File want = pickRoot();
        if (root == null || !want.getAbsolutePath().equals(root.getAbsolutePath())) {
            root = want;
            ready = false;
            failed = false;
        }
    }

    /** 当前实际生效的是哪套：alpine（精简）/ ubuntu（完整）。 */
    public String activeBase() {
        syncRoot();
        return root != null && root.getName().equals(BaseRoot.DIR_NAME) ? "ubuntu" : "alpine";
    }

    /** 精简底座目录（删除完整底座、备份判断时用）。 */
    public File alpineRoot() {
        return new File(base, "rootfs");
    }

    public String state() {
        return state;
    }

    public boolean isReady() {
        return ready;
    }

    public File rootfs() {
        syncRoot();
        return root;
    }

    /**
     * 完整底座（Ubuntu）的启动前检查：目录结构补全、DNS 与软件源写对、/bin/sh 在位。
     * 这里不做解压——解压在「下载并启用」那一步已经做过，并在完成时写了标记。
     */
    private boolean ensureBase() {
        try {
            state = "正在准备完整底座…";
            if (!tmp.exists()) tmp.mkdirs();
            new File(root, "dev").mkdirs();
            new File(root, "proc").mkdirs();
            new File(root, "sys").mkdirs();
            new File(root, "tmp").mkdirs();
            new File(root, "root").mkdirs();
            new File(root, "workspace").mkdirs();
            if (!BaseRoot.looksUsable(root)) {
                failed = true;
                state = "完整底座不完整（缺 /bin/sh 或 apt），建议到设置里删掉重装；这段时间会先用精简版";
                return false;
            }
            File resolv = new File(root, "etc/resolv.conf");
            if (!resolv.exists() || resolv.length() == 0) {
                BaseRoot.writeResolv(root);
            }
            ready = true;
            state = "完整底座就绪";
            return true;
        } catch (Throwable t) {
            failed = true;
            state = "完整底座初始化失败：" + (t.getMessage() == null ? t.toString() : t.getMessage());
            return false;
        }
    }

    public String prootPath() {
        return ctx.getApplicationInfo().nativeLibraryDir + "/libproot_exec.so";
    }

    private String loaderPath() {
        return ctx.getApplicationInfo().nativeLibraryDir + "/libproot_loader.so";
    }

    /** 首次调用解压 rootfs；可重复调用，幂等。 */
    /**
     * 本机主 ABI，例如 arm64-v8a / x86_64。拿不到就返回空串。
     */
    private String abiName() {
        try {
            String[] abis = android.os.Build.SUPPORTED_ABIS;
            return (abis != null && abis.length > 0 && abis[0] != null) ? abis[0] : "";
        } catch (Throwable t) {
            return "";
        }
    }

    /** 每个 ABI 配一份 rootfs：arm64 走原来那份 17MB 的，其它架构走 minirootfs。 */
    private String rootfsAsset() {
        String a = abiName().toLowerCase(Locale.US);
        if (a.contains("arm64") || a.contains("aarch64") || a.length() == 0) return "alpine.tar.gz";
        return "alpine-x86_64.tar.gz";
    }

    /**
     * rootfs 的「指纹」：assets 里用的哪个包 + 包多大。
     * 以前标记文件只写 "ok"，换了随包的 rootfs（比如这次给 x86_64 单独做了一份带 python3 的）
     * 老装置上的旧解压结果还留着，新包里的东西永远进不来。记指纹以后，包一变就自动重解一次。
     */
    private String rootStamp() {
        String a = rootfsAsset();
        long n = -1;
        InputStream in = null;
        try {
            in = ctx.getAssets().open(a);
            n = in.available();
        } catch (Throwable ignored) {
        } finally {
            try { if (in != null) in.close(); } catch (Throwable ignored) { }
        }
        return a + ":" + n;
    }

    private boolean stampOk(File marker) {
        try {
            if (!marker.exists()) return false;
            return rootStamp().equals(Util.readText(marker).trim());
        } catch (Throwable t) {
            return false;
        }
    }

    /** 按 rootfs 自己的版本号写 apk 源，别把 3.25 的底座指到 3.20 的仓库上去。 */
    private void writeRepos(File root) {
        String ver = "v3.20";
        try {
            String rel = Util.readText(new File(root, "etc/alpine-release")).trim();
            if (rel.length() >= 4) {
                String[] p = rel.split("\\.");
                if (p.length >= 2) ver = "v" + p[0] + "." + p[1];
            }
        } catch (Throwable ignored) {
        }
        try {
            writeFile(new File(root, "etc/apk/repositories"),
                    "https://mirrors.tuna.tsinghua.edu.cn/alpine/" + ver + "/main\n"
                            + "https://mirrors.tuna.tsinghua.edu.cn/alpine/" + ver + "/community\n");
        } catch (Throwable t) {
            App.append("debug_sandbox.txt", "[沙箱] 写 apk 源失败：" + t);
        }
    }

    /**
     * 沙箱能不能在这台机器上跑：不再按架构名猜，而是真起一次 proot 看结果。
     * 以前只看 SUPPORTED_ABIS 的名字，x86_64 一律挡在门外；现在 lib/x86_64 里也有一套 proot，
     * 安装时 PackageManager 按 ABI 自动只解压匹配的那套，所以这里改成实测探测：
     * 能打出 --version 就放行，打不出来才把原始报错原样交给用户，不再靠猜。
     */
    private String abiProblem() {
        String proot = prootPath();
        if (!new File(proot).exists()) {
            return "APK 里没有和这台机器（" + abiName() + "）匹配的沙箱程序，所以 Python / C / 真 Node "
                    + "这几条路用不了。这台机器上仍可用内置 JavaScript 引擎跑脚本。";
        }
        Process p = null;
        try {
            ProcessBuilder pb = new ProcessBuilder(proot, "--version");
            pb.redirectErrorStream(true);
            pb.environment().put("PROOT_LOADER", loaderPath());
            pb.environment().put("LD_LIBRARY_PATH", ctx.getApplicationInfo().nativeLibraryDir);
            pb.environment().put("PROOT_TMP_DIR", tmp.getAbsolutePath());
            p = pb.start();
            final Process fp = p;
            final StringBuilder sb = new StringBuilder();
            Thread rd = new Thread(new Runnable() {
                @Override
                public void run() {
                    BufferedReader r = null;
                    try {
                        r = new BufferedReader(new InputStreamReader(fp.getInputStream()));
                        String line;
                        while ((line = r.readLine()) != null && sb.length() < 400) sb.append(line).append('\n');
                    } catch (Throwable ignored) {
                    } finally {
                        try { if (r != null) r.close(); } catch (Throwable ignored) { }
                    }
                }
            });
            rd.setDaemon(true);
            rd.start();
            boolean done = p.waitFor(6000, java.util.concurrent.TimeUnit.MILLISECONDS);
            if (!done) {
                p.destroy();
                return "沙箱程序在这台机器（" + abiName() + "）上 6 秒没有响应，先当成跑不起来。"
                        + "这台机器上仍可用内置 JavaScript 引擎跑脚本。";
            }
            try { rd.join(500); } catch (Throwable ignored) { }
            if (p.exitValue() == 0) return null;
            String first = sb.toString().trim();
            if (first.length() > 200) first = first.substring(0, 200);
            return "沙箱程序在这台机器（" + abiName() + "）上起不来：" + (first.length() == 0 ? "没有输出" : first)
                    + "。这台机器上仍可用内置 JavaScript 引擎跑脚本。";
        } catch (Throwable t) {
            try { if (p != null) p.destroy(); } catch (Throwable ignored) { }
            return "沙箱程序在这台机器（" + abiName() + "）上起不来：" + t + "。"
                    + "这台机器上仍可用内置 JavaScript 引擎跑脚本。";
        }
    }

    public synchronized boolean ensure() {
        if (ready) return true;
        if (failed) return false;
        String abiWhy = abiProblem();
        if (abiWhy != null) {
            state = abiWhy;
            failed = true;
            App.append("debug_sandbox.txt", "[沙箱] " + abiWhy);
            return false;
        }
        syncRoot();
        if (!"alpine".equals(activeBase())) return ensureBase();
        try {
            state = "正在准备 Linux 环境…";
            loadInstalled();
            if (!tmp.exists()) tmp.mkdirs();
            File marker = new File(base, ".ok3");
            if (!stampOk(marker)) {
                App.append("debug_sandbox.txt", "[沙箱] 解压标记与随包 rootfs 不一致（" + rootStamp()
                        + "），重新解压 rootfs（之前装的包会失效）");
                if (root.exists()) deleteTree(root);
                root.mkdirs();
                extractAssets(rootfsAsset(), root);
                chmodTree(root);
                writeFile(new File(root, "etc/resolv.conf"), "nameserver 223.5.5.5\nnameserver 119.29.29.29\n");
                writeRepos(root);
                writeFile(new File(root, "etc/profile"),
                        "export PATH=/usr/local/sbin:/usr/local/bin:/usr/sbin:/usr/bin:/sbin:/bin\n"
                                + "export HOME=/root\n");
                writeFile(marker, rootStamp());
                // rootfs 换成全新的了，之前进程内记的「已装包」全部失效，否则会误报 gcc 已就绪
                installed.clear();
                clearInstalledFile();
            }
            new File(root, "dev").mkdirs();
            new File(root, "proc").mkdirs();
            new File(root, "sys").mkdirs();
            new File(root, "tmp").mkdirs();
            new File(root, "root").mkdirs();
            new File(root, "workspace").mkdirs();
            // 解压完整性自检：/bin/sh 不存在或不可执行，说明解包残缺（历史上有过 tar 半途失败），
            // 直接把 marker 和 rootfs 清掉重解一次，而不是让用户对着「沙箱起不来」猜。
            // 坑：rootfs 里的 /bin/sh 是指向 /bin/busybox 的绝对路径符号链接，Java 的
            // File.exists() 会去「手机系统」找 /bin/busybox（那儿根本没有），于是每次启动都
            // 误判成「解包残缺」，把 rootfs 整片重解——用户装的 gcc / node 全被冲掉。
            // 这里改成自己按 rootfs 内部解析符号链接，绝不再看宿主路径。
            if (!rootHas("bin/sh")) {
                App.append("debug_sandbox.txt", "[沙箱] /bin/sh 不存在，判为解包残缺，重新解压 rootfs");
                deleteTree(root);
                root.mkdirs();
                extractAssets(rootfsAsset(), root);
                chmodTree(root);
                writeFile(new File(root, "etc/resolv.conf"), "nameserver 223.5.5.5\nnameserver 119.29.29.29\n");
                writeFile(new File(root, "etc/hosts"), "127.0.0.1 localhost\n");
                writeRepos(root);
                writeFile(marker, rootStamp());
                // rootfs 换成全新的了，之前进程内记的「已装包」全部失效，否则会误报 gcc 已就绪
                installed.clear();
                clearInstalledFile();
            }
            ready = true;
            // 老装置升级上来时 marker 已存在、但 etc/apk 里可能缺文件（早期版本写坏了），补齐即可
            File repos = new File(root, "etc/apk/repositories");
            if (!repos.exists()) {
                writeRepos(root);
            }
            File resolv = new File(root, "etc/resolv.conf");
            if (!resolv.exists() || resolv.length() == 0) {
                writeFile(resolv, "nameserver 223.5.5.5\nnameserver 119.29.29.29\n");
            }
            state = "Linux 环境就绪";
            return true;
        } catch (Throwable t) {
            failed = true;
            state = "Linux 环境初始化失败：" + (t.getMessage() == null ? t.toString() : t.getMessage());
            return false;
        }
    }

    /** 组装 proot 命令行。workdir 指向 App 工作区，模型写的文件直接挂到 /workspace。 */
    public List<String> prootArgs(String shellCmd) {
        syncRoot();
        List<String> a = new ArrayList<String>();
        a.add(prootPath());
        a.add("-r");
        a.add(root.getAbsolutePath());
        a.add("-0");
        // 关键：安卓 SELinux 禁止 App 私目录里建硬链接，而 apk 装包大量用 link()（同一个二进制
        // 复制成 gcc / gcc-ar / nm 等入口）。不开 --link2symlink 会出现 "failed to rename
        // usr/bin/.apk.xxx to usr/bin/gcc: Permission denied"，gcc 装到一半就废。
        // 真机实测：加 -l 后 apk add gcc 退出码 0，gcc hello.c 编译运行通过。
        a.add("-l");
        a.add("--kill-on-exit");
        a.add("-w");
        a.add("/workspace");
        a.add("-b");
        a.add("/dev");
        a.add("-b");
        a.add("/proc");
        a.add("-b");
        a.add("/sys");
        a.add("-b");
        a.add("/system");
        a.add("-b");
        a.add("/apex");
        a.add("-b");
        a.add("/vendor");
        a.add("-b");
        a.add(new File(base, "tmp").getAbsolutePath() + ":/tmp");
        a.add("-b");
        a.add(new File(ctx.getFilesDir(), "workspace").getAbsolutePath() + ":/workspace");
        a.add("/bin/sh");
        a.add("-lc");
        a.add(shellCmd);
        return a;
    }

    public ProcessBuilder newShell(String shellCmd) {
        ProcessBuilder pb = new ProcessBuilder(prootArgs(shellCmd));
        pb.directory(new File(ctx.getFilesDir(), "workspace"));
        pb.redirectErrorStream(true);
        pb.environment().put("PROOT_LOADER", loaderPath());
        pb.environment().put("LD_LIBRARY_PATH", ctx.getApplicationInfo().nativeLibraryDir);
        pb.environment().put("PROOT_TMP_DIR", tmp.getAbsolutePath());
        if (seccompBroken) {
            pb.environment().put("PROOT_NO_SECCOMP", "1");
        }
        pb.environment().put("HOME", "/root");
        pb.environment().put("TERM", "xterm-256color");
        pb.environment().put("LANG", "C.UTF-8");
        pb.environment().put("PATH", "/usr/local/sbin:/usr/local/bin:/usr/sbin:/usr/bin:/sbin:/bin");
        return pb;
    }

    /** 在沙箱里跑一条命令，拿到真实输出与退出码（供环境探测与装包用）。 */
    public String[] exec(String cmd, int timeoutMs) {
        String[] r = execOnce(cmd, timeoutMs);
        if (!seccompBroken && looksLikeSeccompDeath(r)) {
            // 真机上撞到「Bad system call」：说明这台机子的内核/seccomp 组合不认快速通道，
            // 降级一次并记住，后续都走兼容模式，不反复试错。
            seccompBroken = true;
            r = execOnce(cmd, timeoutMs);
            if (r != null && r.length > 1) {
                r[0] = r[0] + "\n[沙箱已降级到兼容模式：这台机子不支持快速通道]";
            }
        }
        return r;
    }

    private boolean looksLikeSeccompDeath(String[] r) {
        if (r == null || r.length < 2) return false;
        String out = r[0] == null ? "" : r[0].toLowerCase(Locale.US);
        // 以前命令输出里随便打印一句 "seccomp" 就当成崩溃，会把全局降到兼容模式。
        // 现在只认真正的被杀特征：信号码 SIGSYS(159)，或明确写着 bad system call。
        if (out.contains("bad system call")) return true;
        try {
            return Integer.parseInt(r[1]) == 159;   // 128 + 31 = SIGSYS
        } catch (Exception e) {
            return false;
        }
    }

    private String[] execOnce(String cmd, int timeoutMs) {
        String out = "";
        int code = -1;
        Process p = null;
        try {
            if (!ensure()) return new String[]{"沙箱未就绪", "-1"};
            p = newShell(cmd).start();
            try {
                p.getOutputStream().close();
            } catch (Throwable ignored) {
            }
            final StringBuilder sb = new StringBuilder();
            final Process fp = p;
            Thread t = new Thread(new Runnable() {
                public void run() {
                    try {
                        BufferedReader br = new BufferedReader(new InputStreamReader(fp.getInputStream()));
                        String ln;
                        while ((ln = br.readLine()) != null) {
                            synchronized (sb) {
                                if (sb.length() < 40000) sb.append(ln).append('\n');
                            }
                        }
                    } catch (Throwable ignored) {
                    }
                }
            });
            t.setDaemon(true);
            t.start();
            long end = System.currentTimeMillis() + Math.max(3000, timeoutMs);
            while (System.currentTimeMillis() < end) {
                try {
                    code = p.exitValue();
                    break;
                } catch (IllegalThreadStateException e) {
                    Thread.sleep(80);
                }
            }
            if (code == -1 && System.currentTimeMillis() >= end) {
                // proot 会再拉起一层子进程，普通终止信号只杀到外层，真正的活儿还在跑。
                p.destroy();
                p.destroyForcibly();
                out = "[超时 " + timeoutMs + "ms]";
            }
            try {
                t.join(800);
            } catch (Throwable ignored) {
            }
            synchronized (sb) {
                if (out.length() == 0) out = sb.toString().trim();
                else out = sb.toString().trim() + "\n" + out;
            }
        } catch (Throwable e) {
            out = "执行异常：" + e;
        } finally {
            if (p != null) {
                try {
                    p.destroy();
                    p.destroyForcibly();
                } catch (Throwable ignored) {
                }
            }
        }
        return new String[]{out, String.valueOf(code)};
    }

    /**
     * 按 rootfs 内部语义判断路径是否存在：遇到符号链接，按它在 rootfs 里的目标继续找，
     * 不去解析成手机系统的绝对路径（否则 /bin/sh -> /bin/busybox 一律被误判为缺失）。
     */
    public boolean rootHas(String rel) {
        try {
            java.nio.file.Path p = new File(root, rel).toPath();
            for (int hop = 0; hop < 6; hop++) {
                if (java.nio.file.Files.isSymbolicLink(p)) {
                    java.nio.file.Path t = java.nio.file.Files.readSymbolicLink(p);
                    p = t.isAbsolute()
                            ? new File(root, t.toString().replaceFirst("^/+", "")).toPath()
                            : p.getParent().resolve(t).normalize();
                    continue;
                }
                return java.nio.file.Files.exists(p, java.nio.file.LinkOption.NOFOLLOW_LINKS);
            }
        } catch (Throwable ignored) {
        }
        return false;
    }

    /** 探测沙箱里是否已有某个命令。 */
    public boolean has(String cmd) {
        String[] r = exec("command -v " + cmd + " >/dev/null 2>&1 && echo YES || echo NO", 8000);
        return r[0] != null && r[0].contains("YES");
    }

    private static final java.util.HashSet<String> installed = new java.util.HashSet<String>();

    /**
     * 按需装包（apk add）：装完打标记，同一个包一次进程只尝试一次，失败也不再反复拖时间。
     * 走的是 rootfs 里配好的清华 Alpine 镜像，不需要用户做任何事。
     */
    public synchronized boolean install(String pkgs) {
        return install(pkgs, pkgs.trim().split("\\s+")[0]);
    }

    /**
     * pkgs 是 apk 包名，probe 是装完要验证的「命令名」。两者常常不一样（nodejs 包装完的命令
     * 叫 node；musl-dev 根本没有命令），拿包名去 command -v 会永远 MISS，于是被误判成
     * 「半装」，反复卸载重装也无解。所以这里必须分别传。
     */
    public synchronized boolean install(String pkgs, String probe) {
        if (installed.contains(pkgs)) return true;
        boolean ubuntu = "ubuntu".equals(activeBase());
        String pk = pkgs;
        if (ubuntu) {
            // 完整底座里没有 apk，命令叫 node，包名也得换成 apt 认的名字
            pk = pkgs.replaceAll("\\bnodejs?\\b", "nodejs")
                    .replaceAll("\\bpython\\b", "python3")
                    .replaceAll("\\bmusl-dev\\b", "build-essential");
        }
        String[] r;
        // 关键：不能把「apk add」接管道后就只看管道最后一个命令的退出码——tail 永远返回 0，
        // 装失败了也会被当成成功。这里先把真实退出码写进输出，再取日志尾部。
        if (ubuntu) {
            // 完整底座装包要先保证源是对的：x86 上 ports.ubuntu.com 根本没有 amd64 索引（全 404），
            // arm 上 ports 在国内直连常常超时。先按当前源 update，失败就切官方源再试一次。
            String[] up = exec("export DEBIAN_FRONTEND=noninteractive; apt-get update > /tmp/apk_install.log 2>&1; echo UPD=$?", 180000);
            boolean updOk = up[0] != null && up[0].contains("UPD=0");
            if (!updOk) {
                try {
                    BaseRoot.writeAptSources(rootfs(), true);
                } catch (Throwable ignored) {
                }
                up = exec("export DEBIAN_FRONTEND=noninteractive; apt-get update > /tmp/apk_install.log 2>&1; echo UPD=$?", 180000);
                updOk = up[0] != null && up[0].contains("UPD=0");
                App.append("debug_sandbox.txt", "[装包] 首个软件源 update 失败，切官方源后 " + (updOk ? "成功" : "仍失败")
                        + "\n" + (up[0] == null ? "" : up[0]));
            }
            r = exec("export DEBIAN_FRONTEND=noninteractive; apt-get update > /tmp/apk_install.log 2>&1; "
                    + "apt-get install -y --no-install-recommends " + pk + " >> /tmp/apk_install.log 2>&1; "
                    + "echo APK_EXIT=$?; tail -8 /tmp/apk_install.log", 420000);
        } else {
            r = exec("apk add --no-cache " + pk + " > /tmp/apk_install.log 2>&1; "
                    + "echo APK_EXIT=$?; tail -8 /tmp/apk_install.log", 300000);
        }
        boolean ok = r[0] != null && r[0].contains("APK_EXIT=0");
        String first = pk.trim().split("\\s+")[0];
        // 光看 apk 退出码还不够：apk 有可能「报成功但主程序没落地」（以前半装状态就这德行）。
        // 再问一次 command -v，probe 找不到就按失败处理，走卸载重装。probe 为空表示这包没有
        // 对应命令（如 musl-dev），只看 apk 退出码。
        String pv = probe == null ? "" : probe.trim();
        if (ok && pv.length() > 0) {
            String[] c = exec("command -v " + pv + " >/dev/null 2>&1 && echo HAVE || echo MISS", 12000);
            if (c[0] == null || !c[0].contains("HAVE")) {
                ok = false;
                App.append("debug_sandbox.txt", "[装包] 包管理器报成功但找不到命令 " + pv + "，判定半装");
            }
        }
        if (!ok) {
            // 以前装到一半失败（文件没落地但包数据库记成已安装）会让后续 add 直接跳过、
            // 永远修不好。这里遇到失败就先把包卸掉再重装一次，把半残状态清干净。
            String del = ubuntu ? ("apt-get remove --purge -y " + first) : ("apk del " + first);
            String add = ubuntu
                    ? ("export DEBIAN_FRONTEND=noninteractive; apt-get install -y --no-install-recommends " + pk)
                    : ("apk add --no-cache " + pk);
            String[] r2 = exec(del + " > /tmp/apk_repair.log 2>&1; "
                    + add + " >> /tmp/apk_repair.log 2>&1; "
                    + "echo APK_EXIT=$?; "
                    + (pv.length() > 0 ? "command -v " + pv + " >/dev/null 2>&1 && echo HAVE || echo MISS; " : "")
                    + "tail -6 /tmp/apk_repair.log", ubuntu ? 420000 : 300000);
            ok = r2[0] != null && r2[0].contains("APK_EXIT=0")
                    && (pv.length() == 0 || r2[0].contains("HAVE"));
            App.append("debug_sandbox.txt", "[装包] 首次失败，卸载重装 " + first + " → "
                    + (ok ? "成功" : "仍失败") + "\n" + (r2[0] == null ? "" : r2[0]));
            r = r2;
        }
        App.append("debug_sandbox.txt", "[装包] " + pkgs + "（probe=" + pv + "）→ " + (ok ? "成功" : "失败")
                + "\n" + (r[0] == null ? "" : r[0]) + "\nexit=" + r[1]);
        if (ok) {
            installed.add(pkgs);
            saveInstalled();
        }
        return ok;
    }

    // ------------------------------------------------------- 已装包记录（跨进程）

    private static final String PKGS_FILE = "pkgs.txt";   // 旧版本的共用文件名，只用于一次性清理

    /**
     * 已装记录必须按底座分开存：Alpine 里装过 python3，不代表切到 Ubuntu 底座后 python3 还在。
     * 以前共用一份 pkgs.txt，切底座后一路报「已装」，实际每次跑都 command not found。
     */
    private File pkgsFile() {
        String base = "ubuntu".equals(activeBase()) ? "pkgs-ubuntu.txt" : "pkgs-alpine.txt";
        return new File(this.base, base);
    }

    /** 把「这个包已经装好」落到盘上：重装 APK / 进程重建后不用再 apk add 一遍。 */
    private synchronized void saveInstalled() {
        try {
            StringBuilder sb = new StringBuilder();
            for (String s : installed) sb.append(s).append('\n');
            writeFile(pkgsFile(), sb.toString());
        } catch (Throwable ignored) {
        }
    }

    private synchronized void loadInstalled() {
        try {
            File f = pkgsFile();
            // 先清内存：切过底座之后，旧底座那份记录不能留在内存里继续骗人
            installed.clear();
            if (!f.exists()) return;
            for (String ln : Util.readText(f).split("\n")) {
                String s = ln.trim();
                if (s.length() > 0) installed.add(s);
            }
        } catch (Throwable ignored) {
        }
    }

    /** rootfs 重解压时把跨进程记录一起清掉，避免「文件没了但记录说装过」。 */
    private synchronized void clearInstalledFile() {
        try {
            File f = pkgsFile();
            if (f.exists()) f.delete();
            // 另一套底座的记录也一起清：两边共用的是同一份「这台机能跑什么」的判断
            File other = new File(base, "ubuntu".equals(activeBase()) ? "pkgs-alpine.txt" : "pkgs-ubuntu.txt");
            if (other.exists()) other.delete();
        } catch (Throwable ignored) {
        }
    }

    /** 返回当前是「系统能力」还是「需要联网扩展」的说明，界面能直接展示。 */
    public String capabilityLine() {
        // 一条命令一次问完三个，别为了三行字起三次 proot（启动开销比命令本身大得多）
        String[] r = exec("for c in python3 node gcc; do printf '%s=' $c; command -v $c >/dev/null 2>&1 "
                + "&& echo ok || echo no; done", 12000);
        String out = r[0] == null ? "" : r[0];
        StringBuilder sb = new StringBuilder();
        sb.append(out.contains("python3=ok") ? "python3 ✓" : "python3 ✗");
        sb.append(out.contains("node=ok") ? " · node ✓" : " · node ✗（首次运行 .js 会自动装）");
        sb.append(out.contains("gcc=ok") ? " · gcc ✓" : " · gcc ✗（首次编译 .c 会自动装）");
        sb.append("\n当前底座：");
        sb.append("ubuntu".equals(activeBase()) ? "完整发行版（Ubuntu，apt 可用）" : "精简版（Alpine，随包自带）");
        sb.append("\n沙箱通道：");
        sb.append(seccompBroken ? "兼容模式（这台机子不支持快速通道，已自动降级）"
                : "快速通道（系统调用直进内核，文件操作为常规速度）");
        return sb.toString();
    }

    // ---------------------------------------------------------------- assets

    /** 兜底：把可执行目录里的文件都补上 +x，避免个别权限位没还原。 */
    public static void chmodTree(File dir) {
        File[] kids = dir.listFiles();
        if (kids == null) return;
        String p = dir.getAbsolutePath();
        boolean execDir = p.endsWith("/bin") || p.endsWith("/sbin") || p.endsWith("/usr/bin")
                || p.endsWith("/usr/sbin") || p.endsWith("/usr/lib") || p.endsWith("/lib")
                || p.endsWith("/libexec") || p.endsWith("/usr/local/bin");
        for (File k : kids) {
            if (k.isDirectory()) {
                k.setReadable(true, false);
                k.setExecutable(true, false);
                chmodTree(k);
            } else if (k.isFile()) {
                k.setReadable(true, false);
                if (execDir) k.setExecutable(true, false);
            }
        }
    }

    private void extractAssets(String name, File dest) throws Exception {
        InputStream is = ctx.getAssets().open(name);
        extractTarGz(is, dest);
    }

    /** 极简 tar 解包器：支持目录、普通文件、符号链接、硬链接、GNU 长文件名。 */
    public static void extractTarGz(InputStream raw, File dest) throws Exception {
        GZIPInputStream gz = new GZIPInputStream(raw, 1 << 16);
        byte[] hdr = new byte[512];
        String longName = null;
        // 解包总量与条目数也要设闸门：一个坏包（头里写 10GB）能把手机存储直接写满。
        long totalCap = 6L * 1024 * 1024 * 1024;
        int countCap = 200000;
        try {
            android.content.Context c = App.ctx();
            if (c != null) {
                int mb = new Prefs(c).i("rootfs_total_mb", 6144);
                if (mb > 0) totalCap = mb * 1024L * 1024L;
                int fc = new Prefs(c).i("rootfs_files_max", 0);
                if (fc > 0) countCap = fc;
            }
        } catch (Throwable ignored) {
        }
        long written = 0;
        int entries = 0;
        while (true) {
            int read = readFully(gz, hdr, 512);
            if (read < 512) break;
            boolean zero = true;
            for (int i = 0; i < 512; i++) {
                if (hdr[i] != 0) { zero = false; break; }
            }
            if (zero) break;

            String name = str(hdr, 0, 100);
            long size = octal(hdr, 124, 12);
            long mode = octal(hdr, 100, 8);
            char type = (char) hdr[156];
            String link = str(hdr, 157, 100);
            String prefix = str(hdr, 345, 155);
            if (prefix.length() > 0) name = prefix + "/" + name;
            if (longName != null) {
                name = longName;
                longName = null;
            }
            // 头部声明的长度必须合法：负数或大得离谱，后面的所有偏移都会错位，
            // 以前会拿它去 new byte[(int) size]，直接 OutOfMemory。
            if (size < 0 || size > 4L * 1024 * 1024 * 1024) {
                throw new java.io.IOException("tar 条目长度非法（" + size + "），包已损坏：" + name);
            }
            if (++entries > countCap) {
                throw new java.io.IOException("tar 条目数超过上限 " + countCap + "，已停止解包");
            }
            if (type == 'L') {
                byte[] buf = new byte[(int) size];
                readFully(gz, buf, buf.length);
                longName = str(buf, 0, buf.length).trim();
                skipPadding(gz, size);
                continue;
            }
            if (type == 'x' || type == 'g' || type == 'K') {
                byte[] buf = new byte[(int) size];
                readFully(gz, buf, buf.length);
                skipPadding(gz, size);
                continue;
            }
            name = name.replaceAll("^\\./", "");
            if (name.length() == 0 || name.equals(".")) {
                skipData(gz, size);
                continue;
            }
            File f = new File(dest, name);
            // 防目录穿越：压缩包里的条目只能落在 dest 之内（符号链接本身仍按原样保留给 proot 解析）
            try {
                String dcan = dest.getCanonicalPath();
                String fcan = f.getCanonicalPath();
                if (!fcan.equals(dcan) && !fcan.startsWith(dcan + File.separator)) {
                    skipData(gz, size);
                    continue;
                }
            } catch (Throwable ignored) {
            }
            if (type == '5') {
                f.mkdirs();
                f.setReadable(true, false);
                f.setExecutable(true, false);
                skipData(gz, size);
            } else if (type == '2') {
                f.getParentFile().mkdirs();
                symlink(link, f);
                skipData(gz, size);
            } else if (type == '1') {
                // 硬链接目标同样必须在 dest 之内，否则可以拿它把任意路径的内容复制进底座
                File src = new File(dest, link);
                boolean okLink = false;
                try {
                    String dcan = dest.getCanonicalPath();
                    String scan = src.getCanonicalPath();
                    okLink = scan.startsWith(dcan + File.separator);
                } catch (Throwable ignored) {
                }
                f.getParentFile().mkdirs();
                if (okLink && src.isFile() && !f.exists()) copyFile(src, f);
                else App.append("debug_sandbox.txt", "[解包] 跳过硬链接 " + name + " → " + link);
                skipData(gz, size);
            } else {
                if (written + size > totalCap) {
                    throw new java.io.IOException("解包总量超过上限 " + (totalCap / 1024 / 1024)
                            + "MB，已停止（可在设置里调大）");
                }
                f.getParentFile().mkdirs();
                FileOutputStream fos = new FileOutputStream(f);
                long got = 0;
                try {
                    got = copyCount(gz, fos, (int) size);
                } finally {
                    fos.close();
                }
                written += got;
                // 声明长度和真实读到的字节数不一致：包被截断了，这一条是坏的，别当成功
                if (got != size) {
                    throw new java.io.IOException("tar 条目 " + name + " 声明 " + size
                            + " 字节，实际只读到 " + got + " 字节，包不完整");
                }
                skipPadding(gz, size);
                // tar 里的权限位必须还原：少一个 +x，/bin/sh 就会报 "not executable"
                f.setReadable(true, false);
                if ((mode & 0111L) != 0) f.setExecutable(true, false);
            }
        }
        gz.close();
    }

    /** 同 copy，但返回真实写入的字节数，供解包校验声明长度。 */
    private static long copyCount(InputStream in, OutputStream out, int size) throws Exception {
        byte[] buf = new byte[65536];
        long got = 0;
        int left = size;
        while (left > 0) {
            int n = in.read(buf, 0, Math.min(buf.length, left));
            if (n < 0) break;
            out.write(buf, 0, n);
            got += n;
            left -= n;
        }
        return got;
    }

    private static void symlink(String target, File link) {
        if (!link.getParentFile().exists()) link.getParentFile().mkdirs();
        try {
            java.nio.file.Files.createSymbolicLink(link.toPath(), new File(target).toPath());
            return;
        } catch (Throwable ignored) {
        }
        try {
            new ProcessBuilder("/system/bin/ln", "-sf", target, link.getAbsolutePath()).start().waitFor();
        } catch (Throwable ignored) {
        }
    }

    private static void skipData(InputStream in, long size) throws Exception {
        long left = size;
        byte[] buf = new byte[8192];
        while (left > 0) {
            int n = in.read(buf, 0, (int) Math.min(buf.length, left));
            if (n < 0) break;
            left -= n;
        }
        skipPadding(in, size);
    }

    private static void skipPadding(InputStream in, long size) throws Exception {
        long pad = (512 - (size % 512)) % 512;
        // 不能用 skip 了事：压缩流上的 skip 允许返回 0（什么都不跳），一旦返回 0 就提前结束，
        // 后面每个条目的头部都会错位半个块，整个解包就乱套了。这里改成真读真丢。
        byte[] buf = new byte[64];
        long left = pad;
        while (left > 0) {
            int n = in.read(buf, 0, (int) Math.min(buf.length, left));
            if (n < 0) break;
            left -= n;
        }
    }

    private static int readFully(InputStream in, byte[] buf, int len) throws Exception {
        int off = 0;
        while (off < len) {
            int n = in.read(buf, off, len - off);
            if (n < 0) break;
            off += n;
        }
        return off;
    }

    private static void copy(InputStream in, OutputStream out, int len) throws Exception {
        byte[] buf = new byte[8192];
        int left = len;
        while (left > 0) {
            int n = in.read(buf, 0, Math.min(buf.length, left));
            if (n < 0) break;
            out.write(buf, 0, n);
            left -= n;
        }
    }

    private static void copyFile(File src, File dst) throws Exception {
        FileInputStream in = new FileInputStream(src);
        FileOutputStream out = new FileOutputStream(dst);
        copy(in, out, (int) src.length());
        in.close();
        out.close();
    }

    private static String str(byte[] b, int off, int len) {
        int end = off;
        int max = Math.min(off + len, b.length);
        while (end < max && b[end] != 0) end++;
        try {
            return new String(b, off, end - off, "UTF-8");
        } catch (Exception e) {
            return "";
        }
    }

    private static long octal(byte[] b, int off, int len) {
        long v = 0;
        for (int i = off; i < off + len; i++) {
            byte c = b[i];
            if (c == 0 || c == ' ') {
                if (v != 0) break;
                continue;
            }
            if (c < '0' || c > '7') break;
            v = v * 8 + (c - '0');
        }
        return v;
    }

    private static void writeFile(File f, String content) throws Exception {
        f.getParentFile().mkdirs();
        FileOutputStream out = new FileOutputStream(f);
        out.write(content.getBytes("UTF-8"));
        out.close();
    }

    private static void deleteTree(File f) {
        // 符号链接必须先认清：isDirectory() 会跟着链接走，rootfs 里 /lib 这类指向 /usr/lib 的链接
        // 一旦被当成真目录去递归，就会跑到树外面去删东西。链接只删链接本身。
        boolean isLink;
        try {
            isLink = java.nio.file.Files.isSymbolicLink(f.toPath());
        } catch (Throwable t) {
            isLink = false;
        }
        if (!isLink && f.isDirectory()) {
            File[] kids = f.listFiles();
            if (kids != null) for (File k : kids) deleteTree(k);
        }
        f.delete();
    }
}