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
                + "要顺便截图写成 <<RENDER: 网址 shot>>；"
                + "要看「能点什么、能填什么」就先 snap 拿一份带编号的清单：<<RENDER: 网址 | snap>>，"
                + "之后点第几号写 click@编号，往第几号填字写 type@编号=>文字，"
                + "例如 <<RENDER: 网址 | snap | click@3 | snap>>；"
                + "要让页面动起来（翻页、点链接、填搜索框）也可以用文字选择："
                + "<<RENDER: 网址 | click:下一页>>、<<RENDER: 网址 | click#a.next>>、"
                + "<<RENDER: 网址 | type#input[name=q]=>关键词>>、<<RENDER: 网址 | scroll:3>>、"
                + "<<RENDER: 网址 | js:document.title>>，多个动作用 | 连起来，按顺序执行后再取正文。"
                + "要登录才给看的页面：本程序浏览器和 AI 用的是同一份登录票，"
                + "请用户先在本程序「浏览器」里登录一次（账号、密码、验证码一律由用户自己填，你绝不要代填），"
                + "然后再用 RENDER 打开就能看到内容；拿回来还是登录页，就如实说「需要用户登录」，不要猜内容、不要编结果。";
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
        // 动作段：网址 | click:下一页 | scroll:2 …（按顺序执行，再取正文）
        String action = null;
        int bar = a.indexOf('|');
        if (bar > 0) {
            action = a.substring(bar + 1).trim();
            a = a.substring(0, bar).trim();
        }
        if (!a.startsWith("http")) a = "https://" + a;

        // 和 FETCH 走同一道闸门：RENDER 也是真的发请求、真的渲染，不能绕过私网/协议检查。
        String blocked = Guard.reason(a);
        if (blocked != null) {
            return "[工具结果 · RENDER 已拦截]\n这个地址不能打开：" + blocked
                    + "\n（只允许 http/https 的公网页面，不能访问手机自身接口或局域网设备。）";
        }

        MainActivity act = MainActivity.cur;
        if (act == null) {
            return "[工具结果 · RENDER 未执行]\n界面还没起来（应用刚启动或已退到后台）。"
                    + "这种情况下先别用 RENDER，普通网页用 FETCH 就行。";
        }

        c.note("🌐 正在用浏览器渲染：" + Util.truncate(a, 50)
                + (action == null ? "" : " · 动作 " + Util.truncate(action, 40)));
        WebRender.Result r = WebRender.run(act, a, shot, 45000, action);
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
        if (r.actNote != null && r.actNote.length() > 0) {
            sb.append("页面动作执行结果：").append(Util.truncate(r.actNote, 200)).append("\n");
        }
        if (r.png != null) {
            sb.append("截图已存：").append(r.png.getName()).append("（首屏，")
                    .append(Math.max(1, r.png.length() / 1024)).append(" KB）\n");
        } else if (shot) {
            sb.append("截图没拿到（页面可能还没画完），正文已取到。\n");
        }
        if (r.snap) {
            // 编号清单：模型看这一份就够，点的时候直接说第几号
            sb.append("这是带编号的网页清单（点第几号写 click@编号，填第几号写 type@编号=>文字）：\n")
                    .append(text);
            return sb.toString();
        }
        sb.append("渲染后正文 ").append(r.chars).append(" 字符")
                .append(cut ? "，下面只给前 " + cap + " 字符" : "").append("：\n")
                .append(text.length() == 0 ? "（空）" : text);
        return sb.toString();
    }
}
