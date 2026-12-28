package com.codeagent.local;

import android.content.Context;

import java.io.File;
import java.util.List;

/**
 * 自检：代码运行、知识库、运行环境三条链路真跑一遍，把真实输出交回来。
 * 只依赖 Context，不碰智能体内部状态，所以能单独调、单独测。
 */
public class SelfTest {

    private final Context ctx;

    public SelfTest(Context ctx) {
        this.ctx = ctx;
    }

    /** 把多行输出缩进显示；空输出给一句提示，别让用户以为漏了。 */
    private static String indent(String s) {
        if (s == null || s.length() == 0) return "   （无输出）\n";
        StringBuilder sb = new StringBuilder();
        for (String ln : s.split("\n")) sb.append("   ").append(ln).append("\n");
        return sb.toString();
    }
    public String code() {
        StringBuilder sb = new StringBuilder("=== 代码运行自检（真实执行）===\n");
        Workspace ws = new Workspace(ctx);
        // 以前自检直接写 hello.js、还可能跑用户自己的 demo.py，测完也不删：
        // 既覆盖用户文件，又拿别人的代码当自己的通过依据。现在每个语言用自己的临时文件，
        // 名字带时间戳不会撞，跑完只删自己建的，并核对真实输出而不是只看退出码。
        String tag = String.valueOf(System.currentTimeMillis());
        String cName = "_selftest_" + tag + ".c";
        String pyName = "_selftest_" + tag + ".py";
        String jsName = "_selftest_" + tag + ".js";
        String cMark = "c-ok-" + tag;
        String pyMark = "py-ok-" + tag;
        String jsMark = "js-ok-" + tag;
        java.util.List<String> mine = new java.util.ArrayList<String>();
        try {
            if (ws.writeText(cName, "#include <stdio.h>\nint main(){puts(\"" + cMark + "\");return 0;}\n"))
                mine.add(cName);
            if (ws.writeText(pyName, "print('" + pyMark + "', 6*7)\n")) mine.add(pyName);
            if (ws.writeText(jsName, "console.log('" + jsMark + " ' + (6*7));\n")) mine.add(jsName);

            CodeRunner cr = new CodeRunner(ctx, ws);
            String[] names = {pyName, cName, jsName};
            String[] marks = {pyMark, cMark, jsMark};
            int okCount = 0;
            for (int i = 0; i < names.length; i++) {
                String n = names[i];
                if (!new File(ws.dir(), n).exists()) {
                    sb.append(n).append(" → 跳过（临时文件没写成功）\n");
                    continue;
                }
                long t0 = System.currentTimeMillis();
                CodeRunner.Result r = cr.run(n, null);
                long ms = System.currentTimeMillis() - t0;
                String o = (r.output == null ? "" : r.output).trim().replace("\n", " ⏎ ");
                // 退出码 0 不等于跑对了：必须看到自己的标记字符串才算这条路径真的通
                boolean real = r.ok && o.contains(marks[i]);
                if (real) okCount++;
                sb.append(n).append(" → ").append(real ? "OK" : (r.ok ? "输出不对" : "FAIL"))
                        .append(" · ").append(ms).append("ms · ")
                        .append(o.length() > 220 ? o.substring(0, 220) + "…" : o).append("\n");
                App.append("debug_run.txt", "[" + n + "] ok=" + r.ok + " real=" + real + " " + ms + "ms\n" + o);
            }
            sb.append("结果：").append(okCount).append("/").append(names.length).append(" 条运行路径通过");
        } finally {
            // 只清自己建的文件，不动用户工作区里的任何东西
            for (String n : mine) {
                try {
                    File f = ws.resolve(n);
                    if (f != null && f.exists()) f.delete();
                } catch (Throwable ignored) {
                }
            }
        }
        App.dump("debug_run.txt", sb.toString());
        return sb.toString();
    }

    /** 知识库自检：建索引 + 真检索一次，验证 bge 向量链路与命中。 */
    public String knowledge() {
        StringBuilder sb = new StringBuilder("=== 知识库自检（真实执行）===\n");
        long t0 = System.currentTimeMillis();
        KnowledgeBase.Result r = KnowledgeBase.build(ctx, null);
        sb.append("建索引：").append(r.ok ? "OK" : "FAIL").append(" · ").append(r.msg)
                .append(" · ").append(System.currentTimeMillis() - t0).append("ms\n");
        if (!r.ok) {
            App.dump("debug_kb.txt", sb.toString());
            return sb.toString();
        }
        String q = "斐波那契 fibonacci 数列";
        List<KnowledgeBase.Chunk> hits = KnowledgeBase.search(ctx, q, 3, 0.25);
        sb.append("检索「").append(q).append("」→ ").append(hits.size()).append(" 段命中\n");
        for (KnowledgeBase.Chunk ch : hits) {
            String t = ch.text.replace("\n", " ");
            sb.append("  [K").append(ch.id).append("] ").append(ch.src)
                    .append(" · 相似度 ").append(String.format(java.util.Locale.US, "%.2f", ch.score))
                    .append(" · ").append(t.length() > 80 ? t.substring(0, 80) + "…" : t).append("\n");
        }
        sb.append(hits.size() > 0 ? "结论：向量检索可用 ✅" : "结论：没命中，检查 bge 模型或文档内容");
        App.dump("debug_kb.txt", sb.toString());
        return sb.toString();
    }

    public String environment() {
        StringBuilder sb = new StringBuilder("=== 环境自检（真实执行）===\n");
        Sandbox sbx = new Sandbox(ctx);
        long t0 = System.currentTimeMillis();
        boolean ok = sbx.ensure();
        sb.append("1) ensure()=").append(ok).append(" · state=").append(sbx.state())
                .append(" · ").append(System.currentTimeMillis() - t0).append("ms\n");
        sb.append("   rootfs=").append(sbx.rootfs().getAbsolutePath())
                .append(sbx.rootfs().exists() ? " （存在）" : " （不存在）").append("\n");
        if (!ok) {
            App.dump("debug_env.txt", sb.toString());
            return sb.toString();
        }

        String[] a = sbx.exec("cat /etc/alpine-release 2>&1; uname -m; echo PATH=$PATH; "
                + "ls -l /bin/sh /sbin/apk 2>&1; apk --version 2>&1 | head -3", 25000);
        sb.append("2) 基础：\n").append(indent(a[0])).append("   exit=").append(a[1]).append("\n");

        // 不能写成 "apk update | tail -8; echo UPDATE_EXIT=$?"：$? 取的是管道最后一个命令（tail）的
        // 退出码，恒为 0，断网也会显示「源 ✓」。先把真实退出码记下来，再取日志尾部。
        String[] b = sbx.exec("cat /etc/resolv.conf; echo ---; cat /etc/apk/repositories; echo ---; "
                + "apk update > /tmp/upd.log 2>&1; echo UPDATE_EXIT=$?; tail -8 /tmp/upd.log", 90000);
        sb.append("3) 源与 DNS：\n").append(indent(b[0])).append("   exit=").append(b[1]).append("\n");

        String[] c = sbx.exec("apk add --no-cache gcc musl-dev > /tmp/apk.log 2>&1; "
                + "echo APK_EXIT=$?; tail -10 /tmp/apk.log; command -v gcc", 300000);
        sb.append("4) 装 gcc：\n").append(indent(c[0])).append("   exit=").append(c[1]).append("\n");

        String[] d = sbx.exec("printf '#include <stdio.h>\\nint main(){puts(\"sandbox-ok\");return 0;}\\n' > /tmp/t.c; "
                + "gcc -O2 -o /tmp/t /tmp/t.c && /tmp/t; echo CC_EXIT=$?", 60000);
        sb.append("5) 编译并运行：\n").append(indent(d[0])).append("   exit=").append(d[1]).append("\n");

        String[] e = sbx.exec("python3 --version 2>&1; echo PY_EXIT=$?; "
                + "node --version 2>&1; echo NODE_EXIT=$?; "
                + "command -v node >/dev/null 2>&1 && echo NODE_HAVE || echo NODE_MISS", 25000);
        // node 不是 rootfs 自带（python3 才是）。缺了就按需装一次再复测，跟真跑 .js 时同一套逻辑。
        boolean nodeOk = e[0] != null && e[0].contains("NODE_HAVE");
        String nodeTail = "";
        if (!nodeOk) {
            sbx.install("nodejs", "node");
            String[] e2 = sbx.exec("node --version 2>&1; echo NODE_EXIT=$?", 25000);
            nodeOk = e2[0] != null && e2[0].matches("(?s).*v\\d+\\.\\d+\\.\\d+.*");
            nodeTail = "\n   尝试自动安装 nodejs 后复测：\n" + indent(e2[0]) + "   exit=" + e2[1];
        }
        sb.append("6) 运行时：\n").append(indent(e[0])).append("   exit=").append(e[1])
                .append(nodeTail).append("\n");
        sb.append("   说明：exit=127 是 shell 的「找不到这个命令」返回码，只说明这一项缺东西，")
                .append("不代表沙箱坏了（python3 有输出就证明沙箱在跑）。\n");

        boolean basicOk = a[0] != null && a[0].contains("apk-tools");
        boolean netOk = b[0] != null && b[0].contains("UPDATE_EXIT=0");
        boolean gccOk = c[0] != null && c[0].contains("APK_EXIT=0") && c[0].contains("/usr/bin/gcc");
        boolean ccOk = d[0] != null && d[0].contains("sandbox-ok") && d[0].contains("CC_EXIT=0");
        boolean pyOk = e[0] != null && e[0].contains("Python 3");
        StringBuilder line = new StringBuilder();
        line.append("沙箱 ").append(basicOk ? "✓" : "✗");
        line.append(" · 源 ").append(netOk ? "✓" : "✗");
        line.append(" · gcc ").append(gccOk ? "✓" : "✗");
        line.append(" · 编译运行 ").append(ccOk ? "✓" : "✗");
        line.append(" · python3 ").append(pyOk ? "✓" : "✗");
        line.append(" · node ").append(nodeOk ? "✓" : "✗（自动装失败，跑 .js 时会再试）");
        boolean pass = basicOk && netOk && gccOk && ccOk && pyOk && nodeOk;
        sb.append("\n逐项：").append(line).append("\n");
        sb.append("结论：").append(pass ? "6 项全通过 ✅" : "未全通过 ⚠（哪项 ✗ 就对应上面那一步的输出）");
        App.dump("debug_env.txt", sb.toString());
        return sb.toString();
    }
}
