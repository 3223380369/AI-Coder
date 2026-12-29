package com.codeagent.local.tool;

import com.codeagent.local.*;

import java.io.File;

/**
 * 网页渲染：真浏览器跑完脚本再取正文，顺带截一张首屏。
 * 用于"看起来是空的"那种页面（靠脚本画出来的站点），普通站点用 FETCH 就够。
 */
public class ToolShot implements Tool {

    public String name() {
        return "RENDER";
    }

    public String help() {
        return "<<RENDER: 网址>> 用真浏览器打开并执行脚本后取正文（抓回来是空壳的站点就用它），"
                + "要顺便截图写成 <<RENDER: 网址 shot>>";
    }

    public int level() {
        return 3;
    }

    public String group() {
        return "网络";
    }

    public String run(ToolCtx c, String arg, String body) throws Exception {
        if (!c.prefs.toolRenderOn()) {
            return "[工具结果 · RENDER 已被设置关掉]\n设置页「生成与媒体」里把「允许 AI 用内置浏览器渲染网页」关掉了，"
                    + "所以这次不渲染。普通网页改用 FETCH 抓原始内容。";
        }
        String a = arg == null ? "" : arg.trim();
        if (a.length() == 0) return "[工具结果 · RENDER]\n要给网址，例如 <<RENDER: https://example.com>>";

        boolean shot = false;
        if (a.toLowerCase(java.util.Locale.US).endsWith(" shot")) {
            shot = true;
            a = a.substring(0, a.length() - 5).trim();
        }
        if (!a.startsWith("http")) a = "https://" + a;

        MainActivity act = MainActivity.cur;
        if (act == null) {
            return "[工具结果 · RENDER 未执行]\n界面还没起来（应用刚启动或已退到后台）。"
                    + "这种情况下先别用 RENDER，普通网页用 FETCH 就行。";
        }

        c.note("🌐 正在用浏览器渲染：" + Util.truncate(a, 50));
        WebRender.Result r = WebRender.run(act, a, shot, 45000);
        if (r.error != null) {
            return "[工具结果 · RENDER 失败]\n" + r.error + "\n网址：" + a
                    + "\n（可以改用 FETCH 抓原始内容，或者让用户手动打开看一眼。）";
        }

        int cap = c.prefs.i(Prefs.K_PAGE_CHARS, 0) > 0 ? c.prefs.i(Prefs.K_PAGE_CHARS, 0)
                : Math.max(2000, 12000);
        String text = r.text == null ? "" : r.text.trim();
        boolean cut = text.length() > cap;
        if (cut) text = text.substring(0, cap);

        StringBuilder sb = new StringBuilder("[工具结果 · RENDER " + a + "]\n");
        if (r.png != null) {
            sb.append("截图已存：").append(r.png.getName()).append("（首屏，")
                    .append(Math.max(1, r.png.length() / 1024)).append(" KB）\n");
        } else if (shot) {
            sb.append("截图没拿到（页面可能还没画完），正文已取到。\n");
        }
        sb.append("渲染后正文 ").append(r.chars).append(" 字符")
                .append(cut ? "，下面只给前 " + cap + " 字符" : "").append("：\n")
                .append(text.length() == 0 ? "（空）" : text);
        return sb.toString();
    }
}
