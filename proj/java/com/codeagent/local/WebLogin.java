package com.codeagent.local;

import android.content.Context;
import android.webkit.CookieManager;

import java.util.ArrayList;
import java.util.List;

/**
 * 登录状态：AI 和本程序浏览器共用同一份 Cookie（同进程、同一个 WebView 内核），
 * 这个类只管两件事——把「你访问过哪些站点」记下来，好让设置页能按站点查有没有登录票；
 * 以及按你的意思把全机登录票清干净。
 *
 * 为什么不直接列所有站点：安卓的 Cookie 接口只能按网址问「这个站有哪些票」，
 * 没给「把库里所有站都列出来」的接口。所以走记录访问域名这条实路，
 * 查的时候是逐站点真去问一次，问到几条就是几条，不猜、不美化。
 */
public class WebLogin {

    private static final String K_HOSTS = "weblogin_seen_hosts";
    private static final int MAX_HOSTS = 80;

    /** 浏览器每打开一个页面记一笔域名。 */
    public static void noteHost(Context c, String url) {
        try {
            String h = hostOf(url);
            if (h == null || h.length() == 0) return;
            Prefs p = new Prefs(c);
            List<String> list = hosts(p);
            list.remove(h);
            list.add(0, h);
            while (list.size() > MAX_HOSTS) list.remove(list.size() - 1);
            p.setStr(K_HOSTS, join(list));
        } catch (Throwable ignored) {
        }
    }

    /** 看看访问过的站点里，哪些现在带着登录票。 */
    public static String status(Context c) {
        StringBuilder sb = new StringBuilder();
        try {
            List<String> list = hosts(new Prefs(c));
            if (list.isEmpty()) {
                return "还没记录到你访问过哪些站点。先在「浏览器」里打开一个网站（要登录的就登录一次），"
                        + "再回来点这里，就能看到哪些站点带着登录票。";
            }
            CookieManager cm = CookieManager.getInstance();
            StringBuilder withTicket = new StringBuilder();
            int n = 0, shown = 0;
            for (String h : list) {
                if (shown >= 30) break;
                shown++;
                int cnt = countTickets(cm, h);
                if (cnt > 0) {
                    n++;
                    withTicket.append("\n· ").append(h).append("（").append(cnt).append(" 条）");
                }
            }
            sb.append("看过 ").append(list.size()).append(" 个站点，其中 ").append(n).append(" 个带着登录票：");
            sb.append(n == 0 ? "\n（还没有哪个站点留着票：可能你还没登录过，或者刚清过）" : withTicket.toString());
            sb.append("\n\n这些票就存在本机，AI 打开同一个站点时直接复用；不会导出，也不会发给任何服务器。");
        } catch (Throwable t) {
            sb.append("查登录状态出错了：").append(t);
        }
        return sb.toString();
    }

    /** 清掉全机登录票（浏览器和 AI 共用这一份，清完两边都要重新登录）。 */
    public static String clear(Context c) {
        try {
            CookieManager cm = CookieManager.getInstance();
            cm.removeAllCookies(null);
            cm.flush();
            return "已清空本机全部登录票。之后 AI 和浏览器打开需要登录的站点，都会回到未登录状态。";
        } catch (Throwable t) {
            return "清空登录票失败：" + t;
        }
    }

    private static int countTickets(CookieManager cm, String host) {
        int best = 0;
        String[] schemes = {"https://", "http://"};
        for (String pre : schemes) {
            try {
                String v = cm.getCookie(pre + host);
                if (v == null || v.length() == 0) continue;
                int cnt = 0;
                for (String one : v.split(";")) {
                    if (one.trim().length() > 0) cnt++;
                }
                if (cnt > best) best = cnt;
            } catch (Throwable ignored) {
            }
        }
        return best;
    }

    private static List<String> hosts(Prefs p) {
        List<String> out = new ArrayList<String>();
        String s = p.str(K_HOSTS, "");
        if (s == null || s.length() == 0) return out;
        for (String one : s.split("\n")) {
            String t = one.trim();
            if (t.length() > 0 && !out.contains(t)) out.add(t);
        }
        return out;
    }

    private static String join(List<String> list) {
        StringBuilder sb = new StringBuilder();
        for (int i = 0; i < list.size(); i++) {
            if (i > 0) sb.append('\n');
            sb.append(list.get(i));
        }
        return sb.toString();
    }

    /** 从网址里取域名（不带端口、不带路径）。 */
    private static String hostOf(String url) {
        if (url == null) return null;
        String u = url.trim();
        int p = u.indexOf("://");
        if (p < 0) return null;
        String rest = u.substring(p + 3);
        int end = rest.length();
        for (int i = 0; i < rest.length(); i++) {
            char ch = rest.charAt(i);
            if (ch == '/' || ch == '?' || ch == '#') {
                end = i;
                break;
            }
        }
        String h = rest.substring(0, end);
        int colon = h.indexOf(':');
        if (colon >= 0) h = h.substring(0, colon);
        if (h.startsWith("www.")) h = h.substring(4);
        return h;
    }
}
