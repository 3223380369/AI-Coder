package com.codeagent.local;

import java.net.InetAddress;
import java.net.URI;

/**
 * 抓取闸门：模型给出的 URL 必须先过这里，避免被网页/提示词诱导去访问手机自己的 API、
 * 局域网设备（SSRF），或非 http(s) 的奇怪协议。
 *
 * 规则：
 *  - 只允许 http / https；
 *  - 主机名解析出来的所有地址都必须是公网（回环、私有网段、链路本地、组播一律拒）；
 *  - 域名里带 localhost / .local / .lan / .internal 直接拒（不等解析结果）。
 *
 * 注意：这个闸门只用于「模型/研究发起的抓取」。用户自己在浏览器里输 127.0.0.1 不拦，
 * 那是人主动行为；SearXNG 那类自建后端也不走这里。
 */
public final class Guard {

    private Guard() {
    }

    /** 允许抓取返回 true；拒绝时用 reason() 拿人话原因。 */
    public static boolean isFetchable(String urlStr) {
        return reason(urlStr) == null;
    }

    /** 返回 null 表示放行，否则是拦截原因（会展示给用户与日志）。 */
    public static String reason(String urlStr) {
        if (urlStr == null) return "URL 为空";
        String s = urlStr.trim();
        if (s.length() == 0) return "URL 为空";
        URI u;
        try {
            u = new URI(s);
        } catch (Throwable t) {
            return "URL 格式不合法";
        }
        String scheme = u.getScheme() == null ? "" : u.getScheme().toLowerCase(java.util.Locale.US);
        if (!"http".equals(scheme) && !"https".equals(scheme)) {
            return "只允许 http/https（收到 " + (scheme.length() == 0 ? "缺少协议" : scheme) + "）";
        }
        String host = u.getHost();
        if (host == null || host.length() == 0) return "URL 没有主机名";
        String low = host.toLowerCase(java.util.Locale.US);
        if (low.contains("localhost") || low.endsWith(".local") || low.endsWith(".lan")
                || low.endsWith(".internal")) {
            return "本机/内网域名不抓：" + host;
        }
        try {
            InetAddress[] all = InetAddress.getAllByName(host);
            if (all == null || all.length == 0) return "域名解析不到：" + host;
            for (InetAddress a : all) {
                if (bad(a)) {
                    return "目标是内网地址（" + a.getHostAddress() + "），已拦截";
                }
            }
        } catch (Throwable t) {
            return "域名解析失败：" + host;
        }
        return null;
    }

    private static boolean bad(InetAddress a) {
        if (a.isLoopbackAddress() || a.isSiteLocalAddress() || a.isLinkLocalAddress()
                || a.isAnyLocalAddress() || a.isMulticastAddress()) {
            return true;
        }
        // 安卓上的 IPv6 私有段是 fc00::/7（唯一本地地址），而 isSiteLocalAddress() 只认
        // 已经废弃的 fec0::/10，不补这一条的话 http://[fd00::1]/ 能直接绕过闸门。
        byte[] b = a.getAddress();
        return b != null && b.length == 16 && (b[0] & 0xfe) == 0xfc;
    }

    /** 重定向后的最终地址要不要再查一次：HttpURLConnection 会盲跟跳转，必须二次校验。 */
    public static String checkRedirect(String finalUrl) {
        if (finalUrl == null) return null;
        String r = reason(finalUrl);
        if (r != null) {
            App.append("debug_guard.txt", "[Guard] 重定向被拦截：" + finalUrl + " ← " + r);
        }
        return r;
    }
}
