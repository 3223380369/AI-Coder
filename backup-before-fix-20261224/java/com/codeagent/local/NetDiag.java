package com.codeagent.local;

/**
 * 网络自检：在 App 自己的进程里测一遍关键站点，结果写 files/netdiag.txt。
 *
 * 为什么需要它：手机上看到的「抓页失败」经常不是 App 的问题 ——
 * 本地预测 DNS 会把域名解析成 198.18.x.x 假地址，只有部分域名被放行，
 * adb shell 里的 curl 和 App 内的连接走的还不是同一条路，
 * 所以只能在 App 进程里测，测完把真实结论给用户看。
 */
public final class NetDiag {

    private NetDiag() {
    }

    private static final String[] HOSTS = {
            "cn.bing.com", "api.github.com", "pypi.org", "www.python.org",
            "docs.python.org", "nodejs.org", "developer.android.com", "dns.alidns.com",
    };

    public static String run() {
        // 自检必须逐站真连一次：熔断表里残留的“不可达”会让结果全变成「通 0 字 0ms」，看着像成功其实是跳过。
        Util.clearDead();
        StringBuilder sb = new StringBuilder();
        sb.append("=== 网络自检 ").append(new java.util.Date()).append(" ===\n");
        for (String h : HOSTS) {
            long t0 = System.currentTimeMillis();
            try {
                String body = Util.httpGet("https://" + h + "/", null, 9000, 300000);
                long ms = System.currentTimeMillis() - t0;
                sb.append(String.format(java.util.Locale.US, "%-24s 通 %6d 字 %5dms\n",
                        h, body == null ? 0 : body.length(), ms));
            } catch (Throwable t) {
                sb.append(String.format(java.util.Locale.US, "%-24s 失败 %5dms %s%s\n",
                        h, System.currentTimeMillis() - t0, t.getClass().getSimpleName(),
                        t.getMessage() == null ? "" : "：" + Util.truncate(t.getMessage(), 60)));
            }
        }
        // DoH 能不能拿到真地址，决定「DNS 被污染时还有没有救」
        String ip = Util.dohResolve("www.python.org");
        sb.append("DoH www.python.org → ").append(ip == null ? "解析失败" : ip).append("\n");
        if (ip != null) {
            long t0 = System.currentTimeMillis();
            try {
                String b = Util.httpGetPinned("https://www.python.org/downloads/", ip, null, 12000, 400000);
                sb.append("IP 直连(SNI 正常) → ").append(b == null ? 0 : b.length()).append(" 字 ")
                        .append(System.currentTimeMillis() - t0).append("ms\n");
            } catch (Throwable t) {
                sb.append("IP 直连(SNI 正常) → 失败 ").append(t.getClass().getSimpleName())
                        .append(t.getMessage() == null ? "" : "：" + Util.truncate(t.getMessage(), 60)).append("\n");
            }
        }
        App.dump("netdiag.txt", sb.toString());
        return sb.toString();
    }
}
