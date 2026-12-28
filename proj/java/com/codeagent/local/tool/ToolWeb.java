package com.codeagent.local.tool;

import com.codeagent.local.*;

import java.util.Locale;

/**
 * Lightpanda 网页操作：AI 直接指挥一个真浏览器翻页、点链接、填表、滚屏、跑脚本。
 *
 * 和浏览器 tab 的区别：那个是「人看的界面」，这个没有界面，是给 AI 用的内核，
 * 页面状态活在一个常驻进程里，所以能连续的 打开 → 看结构 → 点 → 再看 → 填 → 提交。
 *
 * 底层就是官方那套工具，不做二次发明：
 *   tree / interactiveElements → 页面结构
 *   markdown / html / links     → 正文、源码、链接
 *   click / fill / press / scroll / hover / selectOption / setChecked → 交互
 *   evaluate / extract          → 跑脚本、按 schema 抽数据
 */
public class ToolWeb implements Tool {

    private static final int MAX = 20000;

    public String name() {
        return "WEB";
    }

    public String help() {
        return "<<WEB: 子命令 参数>> 用 Lightpanda 内核真开一个浏览器页面并操作它。"
                + "读页面：<<WEB: md https://cn.bing.com>> 取正文、<<WEB: tree https://xxx>> 看可点元素与输入框、"
                + "<<WEB: links https://xxx>> 列链接；"
                + "操作：<<WEB: click 选择器>>、<<WEB: fill 选择器>>（文本写在正文里）、"
                + "<<WEB: press Enter>>、<<WEB: scroll down 800>>；"
                + "跑脚本：<<WEB: eval 脚本>>。同一个会话里页面是连续状态，先 goto/md 再 click，不用重复说明网址。";
    }

    public int level() {
        return 3;
    }

    public String group() {
        return "网页";
    }

    private static final String P = "[工具结果 · WEB]\n";

    public String run(ToolCtx c, String arg, String body) throws Exception {
        String s = arg == null ? "" : arg.trim();
        String cmd = s;
        String rest = "";
        int sp = s.indexOf(' ');
        if (sp > 0) {
            cmd = s.substring(0, sp).trim();
            rest = s.substring(sp + 1).trim();
        }
        cmd = cmd.toLowerCase(Locale.US);
        if (cmd.length() == 0) return P + "要说明干什么，例如 <<WEB: md https://cn.bing.com>>";

        if ("status".equals(cmd)) return P + Lightpanda.state(c.app);

        if (!Lightpanda.baseReady(c.app)) {
            return P + "还差 Ubuntu 底座：设置 → 沙箱 / 底座 里装一下（约 30M）。"
                    + "Lightpanda 是 glibc 程序，安卓原生跑不了，必须放在底座里。";
        }
        if (!Lightpanda.installed(c.app)) {
            return P + "内核还没下：设置 → 联网研究 → Lightpanda → 装内核（约 72M，一次装好长期用）。";
        }

        Lightpanda.Mcp mcp = Lightpanda.Mcp.get();
        if (c.listener != null) c.listener.onNote("Lightpanda 正在处理：" + (rest.length() > 40 ? rest.substring(0, 40) + "…" : rest));

        String out;
        try {
            out = dispatch(c, mcp, cmd, rest, body);
        } catch (Exception e) {
            // 进程死了就重起一次再试，网页内核偶发 OOM 会自己退
            mcp.stop();
            out = dispatch(c, mcp, cmd, rest, body);
        }
        if (out == null) out = "";
        out = out.trim();
        if (out.length() == 0) out = "（内核没有返回内容）";
        if (out.length() > MAX) {
            out = out.substring(0, MAX) + "\n…（已截断，原文 " + out.length() + " 字；要局部内容就用 tree 限定范围或 md 带选择器）";
        }
        return P + out;
    }

    private String dispatch(ToolCtx c, Lightpanda.Mcp mcp, String cmd, String rest, String body) throws Exception {
        String b = body == null ? "" : body.trim();

        if ("md".equals(cmd) || "markdown".equals(cmd) || "get".equals(cmd) || "read".equals(cmd)) {
            return mcp.call(c.app, "markdown", urlArgs(rest));
        }
        if ("tree".equals(cmd)) {
            return mcp.call(c.app, "tree", urlArgs(rest));
        }
        if ("inter".equals(cmd) || "interactive".equals(cmd) || "forms".equals(cmd)) {
            return mcp.call(c.app, "interactiveElements", urlArgs(rest));
        }
        if ("links".equals(cmd)) {
            return mcp.call(c.app, "links", urlArgs(rest));
        }
        if ("html".equals(cmd)) {
            return mcp.call(c.app, "html", urlArgs(rest));
        }
        if ("goto".equals(cmd) || "open".equals(cmd)) {
            if (rest.length() == 0) return "要给出网址";
            return mcp.call(c.app, "goto", "{\"url\":" + q(rest) + "}");
        }
        if ("click".equals(cmd)) {
            if (rest.length() == 0) return "要给选择器或节点号，例如 <<WEB: click a.more-link>>";
            return mcp.call(c.app, "click", target(rest));
        }
        if ("fill".equals(cmd)) {
            String text = b.length() > 0 ? b : rest;
            String[] kv = splitSelector(rest, text, b.length() > 0);
            if (kv == null) return "写法：<<WEB: fill #kw>> 正文里给要填的字";
            return mcp.call(c.app, "fill", merge(target(kv[0]), "{\"value\":" + q(kv[1]) + "}"));
        }
        if ("press".equals(cmd)) {
            if (rest.length() == 0) return "要按键名，例如 <<WEB: press Enter>>";
            return mcp.call(c.app, "press", "{\"key\":" + q(rest) + "}");
        }
        if ("scroll".equals(cmd)) {
            String dir = rest.toLowerCase(Locale.US);
            int y = 800;
            String sel = null;
            String[] parts = rest.split("\\s+");
            if (parts.length > 0 && ("down".equalsIgnoreCase(parts[0]) || "up".equalsIgnoreCase(parts[0]))) {
                y = "up".equalsIgnoreCase(parts[0]) ? -800 : 800;
                if (parts.length > 1) {
                    try { y = Integer.parseInt(parts[1]); if (y < 0) y = -y; if ("up".equalsIgnoreCase(parts[0])) y = -y; } catch (Throwable ignored) { }
                }
            } else if (rest.length() > 0) {
                sel = rest;
            }
            String a = sel != null ? "{\"selector\":" + q(sel) + ",\"y\":300}" : "{\"x\":0,\"y\":" + y + "}";
            return mcp.call(c.app, "scroll", a);
        }
        if ("eval".equals(cmd) || "js".equals(cmd)) {
            String script = b.length() > 0 ? b : rest;
            if (script.length() == 0) return "要给出脚本，例如 <<WEB: eval document.title>>";
            return mcp.call(c.app, "evaluate", "{\"script\":" + q(script) + "}");
        }
        if ("extract".equals(cmd)) {
            String schema = b.length() > 0 ? b : rest;
            if (schema.length() == 0) return "要给出抽取格式（JSON），例如 {\"title\":\"string\"}";
            return mcp.call(c.app, "extract", "{\"schema\":" + schema + "}");
        }
        if ("details".equals(cmd)) {
            if (!rest.matches("\\d+")) return "要给节点号，例如 <<WEB: details 128>>";
            return mcp.call(c.app, "nodeDetails", "{\"backendNodeId\":" + rest + "}");
        }
        if ("find".equals(cmd)) {
            String[] p = rest.split("\\s+", 2);
            String role = p.length > 0 ? p[0] : "";
            String nm = p.length > 1 ? p[1] : "";
            return mcp.call(c.app, "findElement", "{\"role\":" + q(role) + ",\"name\":" + q(nm) + "}");
        }
        if ("url".equals(cmd)) {
            return mcp.call(c.app, "getUrl", "{}");
        }
        if ("sessions".equals(cmd)) {
            return mcp.call(c.app, "session_list", "{}");
        }
        if ("newsession".equals(cmd)) {
            return mcp.call(c.app, "session_new", rest.length() == 0 ? "{}" : "{\"name\":" + q(rest) + "}");
        }
        return "不认识的子命令：" + cmd + "\n可用：md / tree / inter / links / html / goto / click / fill / press / scroll / eval / extract / details / find / url";
    }

    /** 有网址就带 url；空就是「接着读当前页」。 */
    private static String urlArgs(String rest) {
        if (rest == null || rest.length() == 0) return "{}";
        if (rest.startsWith("http://") || rest.startsWith("https://")) return "{\"url\":" + q(rest) + "}";
        return "{\"selector\":" + q(rest) + "}";
    }

    /** 纯数字当节点号，其余当 CSS 选择器。 */
    private static String target(String rest) {
        if (rest.matches("\\d+")) return "{\"backendNodeId\":" + rest + "}";
        return "{\"selector\":" + q(rest) + "}";
    }

    /**
     * fill 的参数拆分：选择器里可能有空格（"form input[name=x]"），
     * 所以正文有内容时整个 rest 都是选择器；正文为空时按最后一个空格切成「选择器 + 文本」。
     */
    private static String[] splitSelector(String rest, String text, boolean fromBody) {
        if (fromBody) return new String[]{rest, text};
        int at = rest.lastIndexOf(' ');
        if (at <= 0) return null;
        return new String[]{rest.substring(0, at).trim(), rest.substring(at + 1).trim()};
    }

    private static String merge(String a, String b) {
        String x = a.trim();
        if (x.endsWith("}")) x = x.substring(0, x.length() - 1);
        if (x.equals("{")) return b;
        return x + "," + b.substring(1);
    }

    private static String q(String s) {
        try {
            return org.json.JSONObject.quote(s == null ? "" : s);
        } catch (Throwable t) {
            return "\"\"";
        }
    }
}
