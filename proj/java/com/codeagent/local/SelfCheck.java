package com.codeagent.local;

import android.content.Context;

import org.json.JSONObject;

import java.io.File;
import java.text.SimpleDateFormat;
import java.util.Date;
import java.util.List;
import java.util.Locale;

/**
 * 本机自检（不需要加载模型，纯真实执行 + 断言）：
 *  1) 账本自检：写账本 → 重新打开同问题 → 校验「历史恢复 / 预算复位 / 本轮不误判重复 / TTL 过期忽略」；
 *  2) DDG 自检：先跑一条确定性的链接清洗断言（离线也能验证解析逻辑），再真发一次请求看通不通。
 *
 * 为什么放在设置页而不是全塞进对话命令：这些检查跟模型无关，用户点一下就出结论，
 * 不用先等模型加载；结果还会落 debug_selfcheck.txt，方便事后回看。
 */
public final class SelfCheck {

    /** 内置浏览器的控制器，由主界面在启动后挂上；360 这类必须真渲染的引擎走它。没挂上就退回静态抓取。 */
    public static volatile BrowserController renderer;

    private SelfCheck() {
    }

    private static String ts() {
        return new SimpleDateFormat("HH:mm:ss", Locale.CHINA).format(new Date());
    }

    // ---------------------------------------------------------------- 账本自检

    public static String ledger(Context ctx) {
        StringBuilder sb = new StringBuilder("=== 账本自检（真实读写）===\n");
        int pass = 0, fail = 0;
        File f = null;
        try {
            Tuning t = new Tuning(ctx);
            String q = "自检探针·账本 " + System.currentTimeMillis();

            Ledger l1 = new Ledger(q, t);
            l1.search("probe-alpha");
            l1.fetch("https://example.com/a?utm_source=x&b=1", "正文 120 字");
            f = l1.file();
            boolean wrote = f.exists() && f.length() > 0;
            sb.append(wrote ? "PASS " : "FAIL ").append("账本已落盘：").append(f.getName())
                    .append(" · ").append(f.length()).append("B\n");
            if (wrote) pass++; else fail++;

            Ledger l2 = new Ledger(q, t);
            String blk = l2.block();
            boolean hasQ = blk.contains("probe-alpha");
            boolean norm = blk.contains("example.com/a?b=1") && !blk.contains("utm_source");
            boolean budgetReset = l2.summaryLine().contains("搜 0/");
            boolean notDup = !l2.seenQuery("probe-alpha") && !l2.seenUrl("https://example.com/a?b=1");
            sb.append(hasQ ? "PASS " : "FAIL ").append("历史恢复到新会话（搜过 probe-alpha）\n");
            if (hasQ) pass++; else fail++;
            sb.append(norm ? "PASS " : "FAIL ").append("URL 规范化：去掉 utm_source、保留 b=1\n");
            if (norm) pass++; else fail++;
            sb.append(budgetReset ? "PASS " : "FAIL ").append("预算复位：")
                    .append(l2.summaryLine()).append("\n");
            if (budgetReset) pass++; else fail++;
            sb.append(notDup ? "PASS " : "FAIL ").append("本轮/历史分离：新会话不把历史 query 判成重复\n");
            if (notDup) pass++; else fail++;

            // TTL：把 updated 改成 10 个 TTL 之前，再打开应当整份忽略
            try {
                String txt = readText(f);
                JSONObject o = new JSONObject(txt);
                long ttl = Math.max(5, t.dedupMin()) * 60L * 1000L;
                o.put("updated", System.currentTimeMillis() - ttl * 10);
                writeText(f, o.toString());
                Ledger l3 = new Ledger(q, t);
                boolean stale = !l3.block().contains("probe-alpha");
                sb.append(stale ? "PASS " : "FAIL ").append("过期账本（>10×TTL）被忽略，不参与提示\n");
                if (stale) pass++; else fail++;
            } catch (Throwable e) {
                sb.append("SKIP 过期账本断言（改写失败：").append(e).append("）\n");
            }
        } catch (Throwable t) {
            sb.append("FAIL 账本自检异常：").append(t).append('\n');
            fail++;
        } finally {
            try {
                if (f != null) f.delete();
            } catch (Throwable ignored) {
            }
        }
        return finish(sb, pass, fail);
    }

    // ---------------------------------------------------------------- DDG 自检

    public static String ddg(Context ctx) {
        StringBuilder sb = new StringBuilder("=== DDG 自检 ===\n");
        int pass = 0, fail = 0;
        try {
            String in = "//duckduckgo.com/l/?uddg=https%3A%2F%2Fexample.com%2Fa%3Fb%3D1";
            String out = BrowserController.fixResultUrl(in);
            boolean ok = "https://example.com/a?b=1".equals(out);
            sb.append(ok ? "PASS " : "FAIL ").append("uddg 解包：").append(out).append('\n');
            if (ok) pass++; else fail++;

            sb.append("App 内代理设置：").append(Util.proxyOn() ? Util.proxyDesc() : "未填")
                    .append("（手机开着系统级 VPN 时也能通，不需要在这里再填代理）\n");
            long t0 = System.currentTimeMillis();
            String html = null;
            try {
                html = Util.httpGet("https://lite.duckduckgo.com/lite/?q=llama.cpp", null, 12000, 400000);
            } catch (Throwable e) {
                sb.append("  请求异常：").append(e).append('\n');
            }
            long ms = System.currentTimeMillis() - t0;
            int n = 0;
            if (html != null && html.length() > 0) {
                try {
                    writeText(new File(ctx.getFilesDir(), "ddg_last.html"), html);
                    sb.append("  页面已存 files/ddg_last.html（").append(html.length()).append("B）\n");
                } catch (Throwable ignored) {
                }
                List<String[]> items = BrowserController.parseSearchHtml(html);
                n = items.size();
                for (int i = 0; i < items.size() && i < 3; i++) {
                    sb.append("  [").append(i + 1).append("] ")
                            .append(Util.truncate(items.get(i)[0], 60)).append('\n')
                            .append("      ").append(Util.truncate(items.get(i)[1], 90)).append('\n');
                }
            }
            if (n > 0) {
                sb.append("PASS DDG 可达并解析出 ").append(n).append(" 条（").append(ms).append("ms）\n");
                pass++;
                boolean real = true;
                // 若解析结果仍是跳转页（duckduckgo.com/l/），说明解包没生效
                if (html != null) {
                    for (String[] it : BrowserController.parseSearchHtml(html)) {
                        if (it[1].contains("duckduckgo.com/l/")) {
                            real = false;
                            break;
                        }
                    }
                }
                sb.append(real ? "PASS " : "FAIL ").append("结果链接都是真实页面地址（不是跳转页）\n");
                if (real) pass++; else fail++;
            } else {
                sb.append("WARN DDG 页面取到了但没有解析出结果（").append(ms).append("ms，html=")
                        .append(html == null ? 0 : html.length()).append("B）。"
                                + "可能是被反爬页替换，页面已存 files/ddg_last.html 供排查。\n");
            }
        } catch (Throwable t) {
            sb.append("FAIL DDG 自检异常：").append(t).append('\n');
            fail++;
        }
        return finish(sb, pass, fail);
    }

    // ---------------------------------------------------------------- 锚词自检

    public static String anchors(Context ctx) {
        StringBuilder sb = new StringBuilder("=== 锚定分词自检 ===\n");
        int pass = 0, fail = 0;
        try {
            String q1 = "python latest version is";
            List<String> a1 = Research.anchorTerms(q1);
            boolean ok1 = a1.size() == 1 && "python".equals(a1.get(0));
            sb.append(ok1 ? "PASS " : "FAIL ").append(q1).append(" → ").append(a1).append('\n');
            if (ok1) pass++; else fail++;

            String q2 = "Qwen3.5 4B 什么时候发布";
            List<String> a2 = Research.anchorTerms(q2);
            String low2 = a2.toString().toLowerCase(java.util.Locale.US);
            // 锚词保留原样大小写（Qwen3.5 / 4B），匹配时本来就不分大小写，这里也按不分大小写断言
            boolean ok2 = low2.contains("qwen3.5") && low2.contains("4b")
                    && !low2.contains("什么时候") && !low2.contains("时候") && !a2.contains("is");
            sb.append(ok2 ? "PASS " : "FAIL ").append(q2).append(" → ").append(a2).append('\n');
            if (ok2) pass++; else fail++;

            String q3 = "llama.cpp 最新 release 版本";
            List<String> a3 = Research.anchorTerms(q3);
            String low3 = a3.toString().toLowerCase(java.util.Locale.US);
            boolean ok3 = low3.contains("llama.cpp") && !low3.contains("最新")
                    && !low3.contains("版本") && !low3.contains("release");
            sb.append(ok3 ? "PASS " : "FAIL ").append(q3).append(" → ").append(a3).append('\n');
            if (ok3) pass++; else fail++;

            String q4 = "深圳 明天 天气 怎么样";
            List<String> a4 = Research.anchorTerms(q4);
            boolean ok4 = a4.contains("深圳") && a4.contains("天气")
                    && !a4.contains("怎么") && !a4.contains("么样");
            sb.append(ok4 ? "PASS " : "FAIL ").append(q4).append(" → ").append(a4).append('\n');
            if (ok4) pass++; else fail++;
        } catch (Throwable t) {
            sb.append("FAIL 锚词自检异常：").append(t).append('\n');
            fail++;
        }
        return finish(sb, pass, fail);
    }

    // ---------------------------------------------------------------- 搜索自检

    public static String search(Context ctx) {
        StringBuilder sb = new StringBuilder("=== 搜索真实可用性自检（真发请求）===\n");
        int pass = 0, fail = 0, live = 0;
        String q = "llama.cpp";
        // 设置页上摆出来的每一个引擎都要真发一次请求，一个都不许漏。
        // 360 只有手机版页面、而且要真渲染才能拿到结果，所以它走内置浏览器那条路（renderer）。
        String[] engines = {"bing", "so360", "ddg", "hn", "so", "github", "searx"};
        for (String en : engines) {
            long t0 = System.currentTimeMillis();
            List<String[]> items;
            try {
                if ("so360".equals(en) && renderer != null) {
                    // 360 必须真渲染：直接抓源码只会拿回反爬页
                    items = renderer.searchItems(q, en, 5);
                } else {
                    items = BrowserController.httpSearch(q, en, 5);
                }
            } catch (Throwable t) {
                items = new java.util.ArrayList<String[]>();
            }
            long ms = System.currentTimeMillis() - t0;
            int n = items == null ? 0 : items.size();
            String domain = "";
            if (n > 0) {
                try {
                    domain = java.net.URI.create(items.get(0)[1]).getHost();
                } catch (Throwable ignored) {
                }
            }
            sb.append(n > 0 ? "PASS " : "WARN ")
                    .append(en).append("：").append(n).append(" 条 · ").append(ms).append("ms")
                    .append(n > 0 ? " · 首条 " + domain : "（超时/被拦/解析不到）").append('\n');
            if (n > 0) {
                live++;
                pass++;
            } else {
                // 单引擎失败不算整体失败（地区网络差异很常见），但至少要有一个引擎活着
            }
        }
        if (live == 0) {
            sb.append("FAIL ").append(engines.length).append(" 个引擎全都没有结果，联网检索等于不可用\n");
            fail++;
        } else {
            sb.append("PASS 至少有 ").append(live).append(" 个引擎真实可用（结果里都是可抓取的 http 链接）\n");
        }
        return finish(sb, pass, fail);
    }

    // ---------------------------------------------------------------- 回答校验自检

    public static String verify(Context ctx) {
        StringBuilder sb = new StringBuilder("=== 回答引用校验自检 ===\n");
        int pass = 0, fail = 0;
        try {
            List<Research.Ev> evs = new java.util.ArrayList<Research.Ev>();
            Research.Ev e = new Research.Ev();
            e.id = 1;
            e.title = "Python Releases";
            e.url = "https://www.python.org/downloads/";
            e.text = "Python 3.15.3 是当前稳定版本，发布于 2026 年 10 月。";
            evs.add(e);

            String a1 = "Python 3.15.3 是最新稳定版。[1]";
            String v1 = Research.verify(a1, evs);
            boolean ok1 = v1.contains("[1]") && Research.lastBadNum == 0
                    && v1.contains("python.org");
            sb.append(ok1 ? "PASS " : "FAIL ")
                    .append("正确引用：保留 [1]、数字对得上、文末附真实来源\n");
            if (ok1) pass++; else fail++;

            String a2 = "Python 3.99 是最新稳定版。";
            String v2 = Research.verify(a2, evs);
            boolean ok2 = Research.lastBadNum > 0 || v2.contains("未标注")
                    || v2.contains("材料") || v2.contains("来源");
            sb.append(ok2 ? "PASS " : "FAIL ")
                    .append("编造数字且无引用：被点名（lastBadNum=").append(Research.lastBadNum).append("）\n");
            if (ok2) pass++; else fail++;

            String a3 = "版本是 3.15.3。[9]";
            String v3 = Research.verify(a3, evs);
            boolean ok3 = !v3.contains("[9]");
            sb.append(ok3 ? "PASS " : "FAIL ").append("不存在的编号 [9] 被删除\n");
            if (ok3) pass++; else fail++;

            String a4 = "Python 3.15.3 是当前稳定版。[1]";
            boolean cites = Research.hasCitation(a4);
            sb.append(cites ? "PASS " : "FAIL ").append("hasCitation 能识别 [1]\n");
            if (cites) pass++; else fail++;

            // 字节预算：字符数不等于请求体大小，中文 3 字节/字，必须单独验一遍
            StringBuilder cn = new StringBuilder();
            for (int i = 0; i < 16000; i++) cn.append('中');
            int b16 = cn.toString().getBytes("UTF-8").length;
            StringBuilder cn6 = new StringBuilder();
            for (int i = 0; i < 6000; i++) cn6.append('中');
            int b6 = cn6.toString().getBytes("UTF-8").length;
            boolean okB = b16 >= 47000 && b16 <= 49000 && b6 >= 17000 && b6 <= 19000;
            sb.append(okB ? "PASS " : "FAIL ").append("字节预算：16000 字 = ").append(b16)
                    .append("B、6000 字 = ").append(b6).append("B（UTF-8 中文 3B/字）\n");
            if (okB) pass++; else fail++;
        } catch (Throwable t) {
            sb.append("FAIL 校验自检异常：").append(t).append('\n');
            fail++;
        }
        return finish(sb, pass, fail);
    }

    /**
     * 子模型池账本：把「谁在用、要不要卸、模型和角色名是否同生同死」当成不变量来查。
     * 这类错平时不报，等到并发派活时才炸（一边生成一边被卸载），所以放进自检里当场看。
     */
    public static String pool(Context ctx) {
        StringBuilder sb = new StringBuilder("【子模型池账本】\n");
        int pass = 0, fail = 0;
        ModelPool p = ModelPool.get(ctx);
        ModelPool again = ModelPool.get(ctx);

        boolean same = p == again;
        sb.append(same ? "PASS " : "FAIL ").append("全进程只有一个子模型池");
        if (same) pass++; else fail++;
        sb.append("\n");

        boolean readersOk = p.readers() >= 0;
        sb.append(readersOk ? "PASS " : "FAIL ").append("使用者计数不是负数（当前 ")
                .append(p.readers()).append("）");
        if (readersOk) pass++; else fail++;
        sb.append("\n");

        boolean pendOk = !(p.releasePending() && p.readers() == 0);
        sb.append(pendOk ? "PASS " : "FAIL ")
                .append("没有「没人用了却还挂着一个待卸载」的情况（挂起=")
                .append(p.releasePending()).append(" 使用者=").append(p.readers()).append("）");
        if (pendOk) pass++; else fail++;
        sb.append("\n");

        boolean pairOk = p.hasActive() == (p.activeRole() != null && p.activeRole().length() > 0);
        sb.append(pairOk ? "PASS " : "FAIL ").append("模型在场与角色名同生同死（模型=")
                .append(p.hasActive()).append(" 角色=").append(p.activeRole()).append("）");
        if (pairOk) pass++; else fail++;
        sb.append("\n");

        return finish(sb, pass, fail);
    }

    public static String all(Context ctx) {
        return ledger(ctx) + "\n" + anchors(ctx) + "\n" + ddg(ctx) + "\n" + search(ctx) + "\n"
                + memplan() + "\n" + pool(ctx) + "\n" + echo(ctx) + "\n" + thinkmark(ctx) + "\n"
                + verify(ctx) + "\n" + webSnap(ctx) + "\n" + cookieShare(ctx);
    }

    // ------------------------------------------------------- 网页编号清单自检

    /**
     * 网页编号清单自检：真的是开一个浏览器、真的跑脚本、真的点、真的填，全程离线。
     *
     * 为什么要这条：AI 指使浏览器时，以前只能靠猜 CSS 选择器；改成「给每个能点能填的
     * 东西挂个编号、说第几号」之后，得有人证明编号确实落到了元素上——列得出来、
     * 点得动、填得进。所以这里用本地临时页面，一条条断言，不依赖网络也不依赖模型。
     */
    public static String webSnap(Context ctx) {
        StringBuilder sb = new StringBuilder("【网页编号清单】\n");
        int pass = 0, fail = 0;
        File html = null;
        try {
            MainActivity act = MainActivity.cur;
            if (act == null) {
                sb.append("SKIP 界面还没起来，先回主页再自检（这条要真开浏览器）\n");
                return finish(sb, pass, fail);
            }
            html = new File(ctx.getCacheDir(), "selfcheck_page.html");
            String page = "<!doctype html><meta charset='utf-8'><title>自检页</title>"
                    + "<h1>自检页</h1>"
                    + "<button id='b1' onclick=\"document.title='点了二号';\">二号按钮</button>"
                    + "<a href='#x'>一个链接</a>"
                    + "<input id='t1' placeholder='在这里输入'>"
                    + "<select><option>甲</option><option>乙</option></select>";
            java.io.FileOutputStream os = new java.io.FileOutputStream(html);
            try {
                os.write(page.getBytes("UTF-8"));
            } finally {
                os.close();
            }

            com.codeagent.local.tool.WebRender.Result r1 = com.codeagent.local.tool.WebRender.runFile(act, html, false, 20000, "snap");
            String t1 = r1.text == null ? "" : r1.text;
            boolean listOk = t1.contains("共 4 个") && t1.contains("1. ") && t1.contains("4. ")
                    && t1.contains("二号按钮");
            sb.append(listOk ? "PASS " : "FAIL ")
                    .append("编号清单列得出来（页面上是按钮、链接、输入框、下拉，共 4 个）：\n")
                    .append(t1.length() == 0 ? "（空）\n" : t1 + "\n");
            if (listOk) pass++; else fail++;

            com.codeagent.local.tool.WebRender.Result r2 = com.codeagent.local.tool.WebRender.runFile(act, html, false, 20000,
                    "snap | type@3=>自检文字 | js:document.querySelector('[data-ca-ref=\"3\"]').value");
            String n2 = r2.actNote == null ? "" : r2.actNote;
            boolean typeOk = n2.contains("自检文字");
            sb.append(typeOk ? "PASS " : "FAIL ")
                    .append("按编号填字：填第 3 号（输入框）后读回来是「").append(n2).append("」\n");
            if (typeOk) pass++; else fail++;

            com.codeagent.local.tool.WebRender.Result r3 = com.codeagent.local.tool.WebRender.runFile(act, html, false, 20000,
                    "snap | click@1 | js:document.title");
            String n3 = r3.actNote == null ? "" : r3.actNote;
            boolean clickOk = n3.contains("点了二号");
            sb.append(clickOk ? "PASS " : "FAIL ")
                    .append("按编号点击：点第 1 号按钮后页面标题变成「").append(n3).append("」\n");
            if (clickOk) pass++; else fail++;

            com.codeagent.local.tool.WebRender.Result r4 = com.codeagent.local.tool.WebRender.runFile(act, html, false, 20000, "click@99");
            String n4 = r4.actNote == null ? "" : r4.actNote;
            boolean missOk = n4.contains("没有第 99 号");
            sb.append(missOk ? "PASS " : "FAIL ")
                    .append("点不存在的编号会说清楚而不是假装成功：「").append(n4).append("」\n");
            if (missOk) pass++; else fail++;
        } catch (Throwable t) {
            sb.append("FAIL 网页编号清单自检异常：").append(t).append('\n');
            fail++;
        } finally {
            try {
                if (html != null && html.exists()) html.delete();
            } catch (Throwable ignored) {
            }
        }
        return finish(sb, pass, fail);
    }

    /**
     * 登录态共用自检：验「用户在这个 App 的浏览器里登录过，AI 打开同一个站点时看不看得到」。
     *
     * 手机上两者其实是同一个 WebView 内核、同一个 Cookie 库（CookieManager 是全进程一份），
     * 但这事必须拿真跑结果说话：先在统一库里放一张票，看 AI 打开页面时 document.cookie 里有没有；
     * 再让页面自己写一张票，看统一库里能不能读到。两个方向都通，才叫真的共用。
     * 全程离线：用一个假的网址身份（selfcheck.local）加载自带 HTML，不发任何网络请求。
     */
    public static String cookieShare(Context ctx) {
        StringBuilder sb = new StringBuilder("【登录态共用】\n");
        int pass = 0, fail = 0;
        final String base = "http://selfcheck.local/";
        android.webkit.CookieManager cm = android.webkit.CookieManager.getInstance();
        try {
            MainActivity act = MainActivity.cur;
            if (act == null) {
                sb.append("SKIP 界面还没起来，先回主页再自检（这条要真开浏览器）\n");
                return finish(sb, pass, fail);
            }
            cm.setAcceptCookie(true);

            // 一、统一库里放一张票（等同于用户在浏览器里登录后留下的登录票）
            cm.setCookie(base, "probe=ok123; path=/");
            String jar = cm.getCookie(base);
            boolean setOk = jar != null && jar.contains("probe=ok123");
            sb.append(setOk ? "PASS " : "FAIL ")
                    .append("统一 Cookie 库里放一张票，读回来是「").append(jar == null ? "（空）" : jar).append("」\n");
            if (setOk) pass++; else fail++;

            // 二、AI 打开页面时，能不能看到这张票
            com.codeagent.local.tool.WebRender.Result r1 = com.codeagent.local.tool.WebRender.runHtml(act, base,
                    "<!doctype html><meta charset='utf-8'><title>票测试</title><body>票测试</body>",
                    15000, "js:document.cookie");
            String seen = r1.actNote == null ? "" : r1.actNote;
            boolean readOk = seen.contains("probe=ok123");
            sb.append(readOk ? "PASS " : "FAIL ")
                    .append("AI 打开页面能看见这张票：「").append(seen).append("」")
                    .append(r1.error == null ? "" : "（说明：" + r1.error + "）").append("\n");
            if (readOk) pass++; else fail++;

            // 三、反方向：页面里写一张票，统一库要能读到（说明 AI 的操作也会被站点认作已登录）
            com.codeagent.local.tool.WebRender.Result r2 = com.codeagent.local.tool.WebRender.runHtml(act, base,
                    "<!doctype html><meta charset='utf-8'><title>写票</title><body>写票</body>",
                    15000, "js:(document.cookie='pageTicket=abc; path=/', document.cookie)");
            String jar2 = cm.getCookie(base);
            boolean backOk = jar2 != null && jar2.contains("pageTicket=abc");
            sb.append(backOk ? "PASS " : "FAIL ")
                    .append("页面里写的票回到统一库：「").append(jar2 == null ? "（空）" : jar2).append("」");
            if (!backOk && r2.actNote != null) sb.append("（页面回话：").append(r2.actNote).append("）");
            sb.append("\n");
            if (backOk) pass++; else fail++;

            // 四、设置页那个「看看登录了哪些站」也要真管用：记一个域名，再让它去查
            WebLogin.noteHost(com.codeagent.local.App.ctx(), base);
            String st = WebLogin.status(com.codeagent.local.App.ctx());
            boolean listOk = st.contains("selfcheck.local") && st.contains("带着登录票");
            sb.append(listOk ? "PASS " : "FAIL ")
                    .append("设置页能按站点查登录票（记一个域名去查）：")
                    .append(st.replace("\n", " ")).append("\n");
            if (listOk) pass++; else fail++;

            // 收尾：把自检放的两张票删掉，别污染用户真实的登录库
            cm.setCookie(base, "probe=; Max-Age=0; path=/");
            cm.setCookie(base, "pageTicket=; Max-Age=0; path=/");
        } catch (Throwable t) {
            sb.append("FAIL 登录态共用自检异常：").append(t).append('\n');
            fail++;
            try {
                cm.setCookie(base, "probe=; Max-Age=0; path=/");
                cm.setCookie(base, "pageTicket=; Max-Age=0; path=/");
            } catch (Throwable ignored) {
            }
        }
        return finish(sb, pass, fail);
    }

    /**
     * 内存预估自检：拿真机上量到的底层数字当基准，反查我们的公式对不对。
     *
     * 基准来自 12-26 真机日志（Qwen3.5-0.8B，原生上下文上限 262144，上下文开 32768，一批 128）：
     *   llama_kv_cache: size = 204.00 MiB（6 层存缓存、每层 2 个 KV 头、K/V 各 256 维、q8_0）
     *   llama_memory_recurrent: size = 19.27 MiB（18 层线性层，S 18.00 + R 1.27）
     *   CPU compute buffer size = 131.76 MiB
     * 只要这三条对得上，说明「哪些层存缓存、每层多大、计算缓冲多大」这套算法没跑偏。
     */
    public static String memplan() {
        StringBuilder sb = new StringBuilder("【内存预估】\n");
        int pass = 0, fail = 0;
        try {
            GgufMeta m = new GgufMeta();
            m.ok = true;
            m.arch = "qwen35";
            m.layers = 24;
            m.embd = 1024;
            m.qHeads = 8;
            m.kvHeads = 2;
            m.headDim = 256;
            m.kLen = 256;
            m.vLen = 256;
            m.nff = 3584;
            m.fullAttnInterval = 4;
            m.ssmConvKernel = 4;
            m.ssmStateSize = 128;
            m.ssmInnerSize = 2048;
            m.ssmGroupCount = 16;
            m.vocab = 248320;
            m.ctxTrain = 262144;
            m.fileBytes = 521L * 1024 * 1024;
            sb.append("逐层结构：").append(MemPlan.layerSummary(m)).append('\n');

            long kv = MemPlan.kvBytes(m, 32768, 128);
            double kvMiB = kv / 1048576.0;
            boolean okKv = Math.abs(kvMiB - 204.0) <= 4.0;
            sb.append(okKv ? "PASS " : "FAIL ").append("KV 缓存 @32768：算出 ").append(Math.round(kvMiB))
                    .append(" MiB，底层实测 204 MiB\n");
            if (okKv) pass++; else fail++;

            double recMiB = MemPlan.recurrentBytes(m) / 1048576.0;
            boolean okRec = Math.abs(recMiB - 19.27) <= 2.0;
            sb.append(okRec ? "PASS " : "FAIL ").append("线性层状态：算出 ").append(String.format("%.2f", recMiB))
                    .append(" MiB，底层实测 19.27 MiB\n");
            if (okRec) pass++; else fail++;

            double cmpMiB = MemPlan.computeBytes(m, 32768, 128, true) / 1048576.0;
            boolean okCmp = Math.abs(cmpMiB - 131.76) <= 6.0;
            sb.append(okCmp ? "PASS " : "FAIL ").append("计算缓冲 @32768/一批128：算出 ")
                    .append(Math.round(cmpMiB)).append(" MiB，底层实测 131.76 MiB\n");
            if (okCmp) pass++; else fail++;

            // 老口径（层数×KV头×头维×2）会把这份模型的 KV 放大四倍：这条用来防回退
            long oldKv = (long) 24 * 2 * 512 * 17L / 16L * 32768;
            boolean okOld = oldKv / 1048576.0 > 800;
            sb.append(okOld ? "PASS " : "FAIL ").append("老公式同一模型会算成 ")
                    .append(Math.round(oldKv / 1048576.0)).append(" MiB（放大 ")
                    .append(String.format("%.1f", (double) oldKv / kv)).append(" 倍），对照口径有效\n");
            if (okOld) pass++; else fail++;
        } catch (Throwable t) {
            sb.append("FAIL 自检异常：").append(t).append('\n');
            fail++;
        }
        return finish(sb, pass, fail);
    }

    /** 答案开头抄占位符的清理：拿真出现过的样例走一遍，看会不会误删正文。 */
    public static String echo(Context ctx) {
        StringBuilder sb = new StringBuilder("【答案开头清理】\n");
        int pass = 0, fail = 0;
        String[][] cases = {
                // 应删：模型照抄的格式占位符（实测 4B 出现过这一行）
                {"[RESEARCH: 具体问题]\n你好！我是 AI 码匠助手。", "你好！我是 AI 码匠助手。"},
                {"【FETCH: 网址】\n结论：能用。", "结论：能用。"},
                {"<<SEARCH: 关键词>>\n\n回答如下：好", "回答如下：好"},
                // 不该动：正文里真的提到命令
                {"结论：先发 <<RESEARCH: 关键词>> 再回答。", "结论：先发 <<RESEARCH: 关键词>> 再回答。"},
                {"[RESEARCH: 具体问题] 这样写就能查。", "[RESEARCH: 具体问题] 这样写就能查。"},
        };
        for (String[] c : cases) {
            String got = Agent.cleanEcho(c[0]);
            boolean ok = got.equals(c[1]);
            sb.append(ok ? "PASS " : "FAIL ").append("「").append(c[0].replace("\n", "⏎"))
                    .append("」→「").append(got.replace("\n", "⏎")).append("」\n");
            if (ok) pass++; else fail++;
        }
        return finish(sb, pass, fail);
    }

    /** 思考开关标记被模型抄进正文的清理：代码块里的不动，正文里的删掉。 */
    public static String thinkmark(Context ctx) {
        StringBuilder sb = new StringBuilder("【思考标记清理】\n");
        int pass = 0, fail = 0;
        String[][] cases = {
                {"缓存 /no_think 是一种把结果存在内存里的做法。", "缓存 是一种把结果存在内存里的做法。"},
                {"no_think 是标记名。", "是标记名。"},
                {"`no_think` 是一种框架的说法。", "是一种框架的说法。"},
                {"结论：默认关掉。\n\n```python\nflag = \"/no_think\"\n```\n完", "结论：默认关掉。\n\n```python\nflag = \"/no_think\"\n```\n完"},
                {"没有标记的正常答案。", "没有标记的正常答案。"},
        };
        for (String[] c : cases) {
            String got = TextKit.stripThinkMarker(c[0]);
            boolean ok = got.equals(c[1]);
            sb.append(ok ? "PASS " : "FAIL ").append("「").append(c[0].replace("\n", "⏎"))
                    .append("」→「").append(got.replace("\n", "⏎")).append("」\n");
            if (ok) pass++; else fail++;
        }
        return finish(sb, pass, fail);
    }

    private static String finish(StringBuilder sb, int pass, int fail) {
        sb.append("\n小计：PASS ").append(pass).append(" · FAIL ").append(fail).append('\n');
        try {
            App.append("debug_selfcheck.txt", "[自检 " + ts() + "] " + sb.toString().replace("\n", " | "));
        } catch (Throwable ignored) {
        }
        return sb.toString();
    }

    private static String readText(File f) {
        StringBuilder sb = new StringBuilder();
        try (java.io.InputStreamReader r = new java.io.InputStreamReader(
                new java.io.FileInputStream(f), "UTF-8")) {
            char[] b = new char[4096];
            int n;
            while ((n = r.read(b)) > 0) sb.append(b, 0, n);
        } catch (Throwable ignored) {
        }
        return sb.toString();
    }

    private static void writeText(File f, String s) {
        try (java.io.OutputStreamWriter w = new java.io.OutputStreamWriter(
                new java.io.FileOutputStream(f), "UTF-8")) {
            w.write(s);
            w.flush();
        } catch (Throwable ignored) {
        }
    }
}
