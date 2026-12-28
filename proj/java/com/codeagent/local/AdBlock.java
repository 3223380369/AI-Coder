package com.codeagent.local;

import android.content.Context;
import android.util.Log;

import org.json.JSONObject;

import java.io.BufferedReader;
import java.io.File;
import java.io.FileInputStream;
import java.io.FileOutputStream;
import java.io.IOException;
import java.io.InputStream;
import java.io.InputStreamReader;
import java.io.OutputStreamWriter;
import java.util.ArrayList;
import java.util.HashMap;
import java.util.Iterator;
import java.util.List;
import java.util.Locale;

/**
 * 内置浏览器的净化引擎：网络层拦截 + DOM 层清除 + 规则自进化。
 * 设计参考公开实现：
 * 1) shouldInterceptRequest 拦广告域（Qiita/Hidroh 的 WebView Adblock 做法）；
 * 2) EasyList/uBO 的修饰规则 `domain##selector`，只对命中的站点生效；
 * 3) MutationObserver 处理动态插入（对应 dev.to 那篇三层防御里的 JS 观察者）；
 * 4) 规则进化：某选择器在同一站点反复命中，就写进该站点的持久规则，下次开页前先注入。
 */
public class AdBlock {

    /** 广告/统计域名片段：请求命中即返回空响应。只列公认的广告与追踪域，避免误杀 CDN。 */
    private static final String[] AD_HOSTS = {
            "doubleclick.net", "googlesyndication.com", "googleadservices.com", "google-analytics.com",
            "googletagmanager.com", "googletagservices.com", "adservice.google.com", "pagead2.googlesyndication.com",
            "amazon-adsystem.com", "adnxs.com", "adsrvr.org", "rubiconproject.com", "pubmatic.com",
            "criteo.com", "criteo.net", "taboola.com", "outbrain.com", "revcontent.com", "mgid.com",
            "scorecardresearch.com", "quantserve.com", "moatads.com", "adcolony.com", "applovin.com",
            "umeng.com", "cnzz.com", "hm.baidu.com", "pos.baidu.com", "cpro.baidu.com",
            "tanx.com", "alimama.com", "gdt.qq.com", "e.qq.com", "adsmind.gdt.qq.com",
            "union.sogou.com", "sogou.com/union", "chanet.com.cn", "adview.cn", "admaster.com.cn",
            "miaozhen.com", "irs01.com", "imedia.net", "yigao.com", "adpush.cn", "adwo.com",
            // 国内常见的联盟/信息流/统计域：净化默认开时一起拦，避免正文里混进推广卡片
            "cpro.baidustatic.com", "dup.baidustatic.com", "cbjs.baidu.com", "cstm.baidu.com",
            "mobads.baidu.com", "cpro.360.cn", "s.360.cn", "show.360.cn", "ad.360.cn",
            "gorgon.360.cn", "tk.360.cn", "union.360.cn", "cm.360.cn",
            "adsame.com", "allyes.com", "adchina.com", "adjuz.com", "ruixing.com",
            "irs01.net", "miaozhen.com.cn", "webrtc-analytics.com", "vamvideo.com",
            "gdt.qq.com", "e.qq.com", "adsmind.qq.com", "v.qq.com/ads",
            "advertising.alibaba.com", "tanx.taobao.com", "simba.taobao.com",
            "analytics.umeng.com", "log.umsns.com", "sdk.umeng.com",
            "talkingdata.com", "growingio.com", "sensorsdata.cn", "hm.baidu.com"
    };

    /** URL 路径里的广告特征。 */
    private static final String[] AD_PATHS = {
            "/adserver/", "/adservice/", "/ads/", "/advert/", "/banner/ad", "?adid=", "&adid=",
            "/pagead/", "/popunder", "/prebid/", "/gpt.js", "/adsbygoogle.js",
            "/cpro/", "/cbjs/", "/ssp/", "/adx/", "/nativead", "/sponsor/", "/tuiguang/",
            "/adclick/", "/adunion/", "/openads/", "?union_id=", "&union_id=", "?ad_from=",
            "/api/ad/", "/adsense/", "/bannerad/", "/interstitial/"
    };

    /** 通用修饰选择器（EasyList 的 ## 规则，去掉域名前缀即全局生效）。 */
    private static final String[] COSMETIC = {
            "ins.adsbygoogle", ".adsbygoogle", "[data-ad-slot]", "[data-ad-client]", "[data-google-query-id]",
            "#google_ads", "[id^=google_ads]", "[id^=div-gpt-ad]", "[id^=adsense]",
            "[class*=advert]", "[id*=advert]", "[class*=adsbygoogle]", "[class*=sponsor-box]",
            "[class*=sponsor_banner]", "[id*=taboola]", "[class*=taboola]", "[id*=outbrain]", "[class*=outbrain]",
            "[class*=guanggao]", "[id*=guanggao]", "[class*=ad-banner]", "[id*=ad-banner]",
            "[class*=banner-ad]", "[class*=float-ad]", "[id*=floatAd]", "[class*=popup-ad]",
            "[class*=download-app-bar]", "[class*=openapp]", "iframe[src*=doubleclick]",
            "iframe[src*=googlesyndication]", "iframe[src*=criteo]", "iframe[src*=taboola]",
            // 信息流/联盟卡片常见 class 命名（只删带 ad 语义的容器，避免误伤正文）
            "[class*=cpro]", "[id*=cpro]", "[class*=union-ad]", "[class*=ad-item]", "[class*=ad-item-]",
            "[class*=ad-container]", "[class*=ad-wrap]", "[class*=ad_box]", "[class*=adbox]",
            "[class*=gg-ad]", "[class*=gg_ad]", "[class*=ad-slot]", "[class*=adslot]",
            "[class*=tj-ad]", "[class*=tuiguang]", "[id*=tuiguang]", "[class*=dsp-ad]",
            "[class*=info-flow-ad]", "[class*=feed_ad]", "[class*=recommend_card_ad]"
    };

    /** 严格模式追加（默认开）：弹层、浮层、推荐流广告位、社媒按钮条。 */
    private static final String[] STRICT_EXTRA = {
            "[class*=fixed-ad]", "[class*=sticky-ad]", "[class*=adhesive]", "[class*=interstitial]",
            "[id*=interstitial]", "[class*=reward-ad]", "[class*=native-ad]", "[class*=feed-ad]",
            "[class*=recommend-ad]", "[class*=hot-recommend]", "[class*=qrcode-guide]",
            "[class*=app-guide]", "[class*=smart-banner]", "[class*=open-in-app]"
    };

    /** 命中这些文字的小块元素直接删（本身就是「广告」标签）。 */
    private static final String AD_WORDS = "广告|赞助|推广|推广链接|Sponsored|Advertisement|Ad·";

    private final File file;
    private final HashMap<String, Integer> counts = new HashMap<String, Integer>();
    private final HashMap<String, List<String>> learned = new HashMap<String, List<String>>();
    private boolean dirty = false;

    /** 从 EasyList China 解析出的规则集。 */
    private final java.util.HashSet<String> blockHosts = new java.util.HashSet<String>();
    private final java.util.HashSet<String> allowHosts = new java.util.HashSet<String>();
    private final HashMap<String, List<String>> cssByDomain = new HashMap<String, List<String>>();
    private final ArrayList<String> cssGeneric = new ArrayList<String>();
    private volatile boolean filtersReady = false;
    private static volatile String lastStatus = "未载入";

    /** 给设置页显示的一行规则状态；载入/同步后由实例更新。 */
    public static String ruleStatus() {
        return lastStatus;
    }

    /** 全局修饰规则上限与单站点上限，按机器内存由 Tuning 下发；0 = 关闭规则层。 */
    private int genericLimit = 700;
    private int perDomainLimit = 60;
    private Context appCtx;

    public AdBlock(Context c) {
        appCtx = c;
        file = new File(c.getFilesDir(), "adblock_rules.txt");
        load();
        loadFilters(c);
    }

    /** 内存大的机器可以吃下更多规则；内存小就收缩，避免每页注入过重。
     *  注意：规则是在构造时解析的，所以改限值必须重新解析，否则永远是默认 700 条。 */
    public synchronized void setLimits(int generic, int perDomain) {
        int g = Math.max(0, generic);
        int per = Math.max(10, perDomain);
        if (g == genericLimit && per == perDomainLimit) return;
        genericLimit = g;
        perDomainLimit = per;
        if (appCtx == null) return;
        blockHosts.clear();
        allowHosts.clear();
        cssByDomain.clear();
        cssGeneric.clear();
        filtersReady = false;
        loadFilters(appCtx);
    }

    /**
     * 解析 ABP/EasyList 语法的常用子集：
     * ||host^ 屏蔽域名；@@||host^ 白名单；domain##selector 站点修饰；##selector 全局修饰。
     * 带通配、路径、$ 修饰（除域名外）的规则先跳过，宁缺勿错杀。
     */
    private synchronized void loadFilters(Context c) {
        BufferedReader r = null;
        int net = 0, css = 0;
        try {
            InputStream in = c.getAssets().open("easylistchina.txt");
            // 线上补强规则（uBO / AdGuard / EasyList China 最新版）追加在同一解析流里，
            // 与内置规则同语法、同限流，不需要两套解析器。
            File online = new File(c.getFilesDir(), "adblock_online.txt");
            if (online.isFile() && online.length() > 1024) {
                in = new java.io.SequenceInputStream(in, new FileInputStream(online));
            }
            r = new BufferedReader(new InputStreamReader(in, "UTF-8"));
            String line;
            while ((line = r.readLine()) != null) {
                String s = line.trim();
                if (s.length() == 0 || s.startsWith("!") || s.startsWith("[")
                        || (s.startsWith("#") && !s.startsWith("##"))) continue;
                boolean allow = false;
                if (s.startsWith("@@")) {
                    allow = true;
                    s = s.substring(2);
                }
                int ci = s.indexOf("##");
                if (ci < 0) ci = s.indexOf("#@#");
                if (ci >= 0) {
                    if (s.contains("#@#")) continue;          // 例外修饰规则暂不支持
                    String dom = s.substring(0, ci).trim();
                    String sel = s.substring(ci + 2).trim();
                    if (!validSelector(sel)) continue;
                    if (dom.length() == 0) {
                        if (cssGeneric.size() < genericLimit) {
                            cssGeneric.add(sel);
                            css++;
                        }
                    } else {
                        if (dom.contains("~") || dom.contains("*")) continue;
                        String[] ds = dom.split(",");
                        for (String d : ds) {
                            String key = d.trim().toLowerCase(Locale.US);
                            if (key.length() == 0) continue;
                            List<String> l = cssByDomain.get(key);
                            if (l == null) {
                                l = new ArrayList<String>();
                                cssByDomain.put(key, l);
                            }
                            if (l.size() < perDomainLimit && !l.contains(sel)) {
                                l.add(sel);
                                css++;
                            }
                        }
                    }
                    continue;
                }
                if (!s.startsWith("||")) continue;
                // uBO/AdGuard 的域名规则常带 $third-party、$script 这类选项；
                // 只取域名部分再判，不要把整条规则扔掉（否则线上规则大半进不来）。
                // 带 $third-party / $script 这类选项的规则：选项本身决定「只挡第三方」或「只挡脚本」，
                // 我们还不支持按选项判。以前是先切掉 $ 后面、再判断「有没有 $」，第二步永远为假，
                // 于是这些规则被当成「无条件屏蔽整站」，把第一方请求也挡了（登录、图片全挂）。
                // 现在直接跳过，宁缺勿错杀。
                if (s.indexOf('$') > 2) continue;
                int caret = s.indexOf('^');
                String host = caret > 2 ? s.substring(2, caret) : "";
                if (host.length() < 4) continue;
                if (host.contains("/") || host.contains("*")
                        || host.contains("|") || host.contains("?")) continue;
                if (allow) allowHosts.add(host.toLowerCase(Locale.US));
                else {
                    blockHosts.add(host.toLowerCase(Locale.US));
                    net++;
                }
            }
            filtersReady = true;
            String src = online.isFile() && online.length() > 1024
                    ? "内置 + 线上 " + (online.length() / 1024) + "KB" : "仅内置";
            lastStatus = src + " · 域名 " + blockHosts.size() + " 条 · 修饰 "
                    + cssRuleCount() + " 条 · 白名单 " + allowHosts.size();
            Log.d("AdBlock", "规则载入：网络 " + net + " 条，修饰 " + css + " 条，白名单 " + allowHosts.size());
            App.append("debug_adblock.txt", "net=" + net + " css=" + css + " allow=" + allowHosts.size()
                    + " generic=" + cssGeneric.size() + " domains=" + cssByDomain.size());
        } catch (Throwable t) {
            Log.d("AdBlock", "规则载入失败 " + t);
        } finally {
            try {
                if (r != null) r.close();
            } catch (Throwable ignored) {
            }
        }
    }

    private static boolean validSelector(String sel) {
        if (sel.length() < 2 || sel.length() > 120) return false;
        if (sel.contains("{") || sel.contains("}") || sel.contains(";")) return false;
        if (sel.startsWith("+") || sel.startsWith("~") || sel.startsWith("^")) return false;
        if (sel.contains(":has-text") || sel.contains(":xpath")) return false;
        return true;
    }

    public int netRuleCount() {
        return blockHosts.size();
    }

    /**
     * 从公开仓库同步规则（需联网）：EasyList China 官方源、uBlock Origin 的 uAssets、
     * AdGuard 中文过滤里的广告服务器清单。只取订阅文本里的域名/选择器子集，
     * 落盘成 files/adblock_online.txt 与内置 EasyList 走同一套解析；失败时保留旧规则。
     */
    public String syncNow(Context c) {
        String[] urls = {
                "https://easylist-downloads.adblockplus.org/easylistchina.txt",
                // GitHub raw 在国内常被掐，用 jsDelivr 镜像同一份 uBO/AdGuard 仓库文件
                "https://cdn.jsdelivr.net/gh/uBlockOrigin/uAssets@master/filters/filters.txt",
                "https://cdn.jsdelivr.net/gh/uBlockOrigin/uAssets@master/filters/badware.txt",
                "https://cdn.jsdelivr.net/gh/AdguardTeam/AdguardFilters@master/ChineseFilter/sections/adservers.txt"
        };
        StringBuilder all = new StringBuilder();
        int ok = 0;
        long bytes = 0;
        Util.clearDead();   // 换网/开代理后要重试，不能沿用上次的“死域名”缓存
        App.append("debug_adblock.txt", "同步开始，共 " + urls.length + " 个源");
        for (String u : urls) {
            try {
                String t = Util.httpGet(u, null, 30000, 3 * 1024 * 1024);
                App.append("debug_adblock.txt", "源 " + u.substring(0, Math.min(u.length(), 48))
                        + " → " + (t == null ? "null" : t.length() + "B"));
                if (t != null && t.length() > 1000) {
                    all.append(t).append('\n');
                    ok++;
                    bytes += t.length();
                }
            } catch (Throwable t) {
                App.append("debug_adblock.txt", "同步失败 " + u + " " + t);
            }
        }
        if (ok == 0) return "规则同步失败（四个源都没拿到，检查网络/代理）";
        try {
            File f = new File(c.getFilesDir(), "adblock_online.txt");
            OutputStreamWriter w = new OutputStreamWriter(new FileOutputStream(f), "UTF-8");
            w.write(all.toString());
            w.close();
        } catch (Throwable t) {
            return "规则写入失败：" + t;
        }
        // 清空旧集合后按「内置 + 新下载」重新解析，避免两轮叠加导致重复注入；
        // 重建期间持锁，避免 WebView 线程正好读到清空到一半的规则集。
        synchronized (this) {
            blockHosts.clear();
            allowHosts.clear();
            cssByDomain.clear();
            cssGeneric.clear();
            filtersReady = false;
            loadFilters(c);
        }
        return "已同步 " + ok + " 个源 · " + (bytes / 1024) + "KB · 域名规则 "
                + blockHosts.size() + " 条 · 修饰规则 " + cssRuleCount() + " 条";
    }

    public synchronized int cssRuleCount() {
        // 以前是「全局选择器数 + 有规则的域名数」，把站点数当规则数报。
        // 现在按真实规则条数算：全局选择器 + 每个域名的选择器逐条累加。
        int n = cssGeneric.size();
        for (List<String> l : cssByDomain.values()) if (l != null) n += l.size();
        return n;
    }

    // ------------------------------------------------------------------ 网络层

    /** 请求是否属于广告/追踪（先查白名单，再查规则域名，最后是内置特征）。 */
    public synchronized boolean blocked(String url) {
        if (url == null) return false;
        String u = url.toLowerCase(Locale.US);
        if (!u.startsWith("http")) return false;
        String host = hostOf(u);
        if (host.length() > 0) {
            if (hitSuffix(allowHosts, host)) return false;
            if (hitSuffix(blockHosts, host)) return true;
        }
        return isAdUrl(u);
    }

    private static String hostOf(String u) {
        int i = u.indexOf("://");
        if (i < 0) return "";
        int start = i + 3;
        int end = u.length();
        for (int k = start; k < u.length(); k++) {
            char ch = u.charAt(k);
            if (ch == '/' || ch == '?' || ch == '#') {
                end = k;
                break;
            }
        }
        String h = u.substring(start, end);
        int at = h.indexOf('@');
        if (at >= 0) h = h.substring(at + 1);
        int colon = h.indexOf(':');
        if (colon >= 0) h = h.substring(0, colon);
        return h;
    }

    private static boolean hitSuffix(java.util.Set<String> set, String host) {
        String h = host;
        while (h.length() > 0) {
            if (set.contains(h)) return true;
            int i = h.indexOf('.');
            if (i < 0) return false;
            h = h.substring(i + 1);
        }
        return false;
    }

    /** 内置广告/追踪特征（规则表之外再兜一层）。 */
    public static boolean isAdUrl(String url) {
        if (url == null) return false;
        String u = url.toLowerCase(Locale.US);
        if (!u.startsWith("http")) return false;
        for (String h : AD_HOSTS) {
            if (u.contains("//" + h) || u.contains("." + h) || u.contains("/" + h)) return true;
        }
        for (String p : AD_PATHS) {
            if (u.contains(p)) return true;
        }
        return false;
    }

    /** 去掉追踪参数，减少跳转链与个性化广告。 */
    public static String cleanUrl(String url) {
        if (url == null) return null;
        String u = url;
        int q = u.indexOf('?');
        if (q < 0) return u;
        String base = u.substring(0, q);
        String[] parts = u.substring(q + 1).split("&");
        StringBuilder sb = new StringBuilder();
        String[] drop = {"utm_", "spm", "from=", "fbclid", "gclid", "msclkid", "share_token",
                "ref=", "refer=", "scene=", "srcid", "tt_from", "isappinstalled"};
        for (String p : parts) {
            if (p.length() == 0) continue;
            String low = p.toLowerCase(Locale.US);
            boolean skip = false;
            for (String d : drop) {
                if (low.startsWith(d) || (d.endsWith("=") && low.startsWith(d))) {
                    skip = true;
                    break;
                }
            }
            if (skip) continue;
            if (sb.length() > 0) sb.append('&');
            sb.append(p);
        }
        return sb.length() == 0 ? base : base + "?" + sb;
    }

    // ------------------------------------------------------------------ DOM 层

    /** 生成注入脚本；domain 用于带上该站点已进化的专属规则。 */
    public synchronized String js(String domain, boolean strict) {
        List<String> sel = new ArrayList<String>();
        for (String s : COSMETIC) sel.add(s);
        if (strict) for (String s : STRICT_EXTRA) sel.add(s);
        // EasyList China 的全局修饰规则（条数跟着 genericLimit 走）
        int injectCap = Math.max(120, genericLimit);
        for (int i = 0; i < cssGeneric.size() && sel.size() < injectCap; i++) sel.add(cssGeneric.get(i));
        // 命中站点的专属修饰规则（含父域）
        String h = domain == null ? "" : domain.toLowerCase(Locale.US);
        while (h.length() > 0) {
            List<String> l = cssByDomain.get(h);
            if (l != null) {
                for (String s : l) {
                    if (sel.size() >= injectCap + 80) break;
                    if (!sel.contains(s)) sel.add(s);
                }
            }
            int d = h.indexOf('.');
            if (d < 0) break;
            h = h.substring(d + 1);
        }
        List<String> mine = learned.get(domain);
        if (mine != null) sel.addAll(mine);

        StringBuilder arr = new StringBuilder("[");
        for (int i = 0; i < sel.size(); i++) {
            if (i > 0) arr.append(',');
            arr.append('"').append(sel.get(i).replace("\\", "\\\\").replace("\"", "\\\"")).append('"');
        }
        arr.append(']');

        String words = AD_WORDS.replace("\"", "\\\"");
        return "(function(){"
                + "if(window.__abOn)return;window.__abOn=1;window.__abHits=window.__abHits||{};"
                + "var sel=" + arr + ";"
                + "var css='[data-ab-hidden]{display:none!important}';"
                + "try{var st=document.createElement('style');st.textContent=css;"
                + "(document.head||document.documentElement).appendChild(st);}catch(e){}"
                + "function hit(s){var k=s;window.__abHits[k]=(window.__abHits[k]||0)+1;}"
                + "function kill(el,s){try{el.setAttribute('data-ab-hidden','1');el.style.setProperty('display','none','important');"
                + "if(el.parentNode)el.parentNode.removeChild(el);hit(s);}catch(e){}}"
                + "function sweep(root){"
                + "for(var i=0;i<sel.length;i++){var list;try{list=(root.querySelectorAll?root:document).querySelectorAll(sel[i]);}catch(e){continue;}"
                + "for(var j=0;j<list.length;j++)kill(list[j],sel[i]);}"
                // 浮层/弹窗启发式：固定定位、高 z-index、覆盖大半个屏幕、几乎没有正文
                + "try{var all=document.querySelectorAll('body *');"
                + "var vw=window.innerWidth,vh=window.innerHeight;"
                + "for(var k=0;k<all.length;k++){var e=all[k];var cs=getComputedStyle(e);"
                + "if(cs.position!=='fixed'&&cs.position!=='sticky')continue;"
                + "var z=parseInt(cs.zIndex||'0',10);if(!(z>=900))continue;"
                + "var r=e.getBoundingClientRect();"
                + "if(r.width*r.height<vw*vh*0.35)continue;"
                + "var t=(e.innerText||'').trim();"
                + "if(t.length>220)continue;"
                + "if(e.querySelector('video,article'))continue;"
                + "kill(e,'__overlay__');}}catch(e){}"
                // 文字判定：只剩「广告 / 赞助 / 推广」的标签块
                + "try{var cand=document.querySelectorAll('span,div,em,label,a');"
                + "var re=new RegExp('^(" + words + ")$','i');"
                + "for(var m=0;m<cand.length;m++){var x=cand[m];var tx=(x.innerText||'').trim();"
                + "if(tx.length===0||tx.length>12)continue;if(!re.test(tx))continue;"
                + "if(x.querySelector('img,video,p'))continue;kill(x,'__adlabel__');}}catch(e){}"
                + "}"
                + "sweep(document);"
                + "try{var mo=new MutationObserver(function(ms){"
                + "for(var i=0;i<ms.length;i++){var a=ms[i].addedNodes;"
                + "for(var j=0;j<a.length;j++){var n=a[j];if(n.nodeType===1)sweep(n);}}});"
                + "mo.observe(document.documentElement,{childList:true,subtree:true});}catch(e){}"
                + "})();";
    }

    /** 读回本页命中统计（页面加载完后由 Java 侧 evaluateJavascript 调用）。 */
    public static String statsJs() {
        return "(function(){try{return window.__abHits?JSON.stringify(window.__abHits):'';}catch(e){return '';}})()";
    }

    // ------------------------------------------------------------------ 规则进化

    /** 同一选择器在同一站点累计命中 3 次，就升级为该站点的持久规则。 */
    public synchronized void learn(String domain, String json) {
        if (domain == null || json == null || json.length() == 0) return;
        if (json.length() > 4000) json = json.substring(0, 4000);
        try {
            JSONObject o = new JSONObject(json);
            Iterator<String> it = o.keys();
            while (it.hasNext()) {
                String s = it.next();
                if (s == null || s.length() < 3 || s.length() > 120) continue;
                if (s.startsWith("__")) continue;
                int n = o.optInt(s, 0);
                if (n <= 0) continue;
                String key = domain + "\t" + s;
                Integer old = counts.get(key);
                int now = (old == null ? 0 : old) + n;
                counts.put(key, now);
                if (now >= 3 && !has(domain, s)) {
                    List<String> l = learned.get(domain);
                    if (l == null) {
                        l = new ArrayList<String>();
                        learned.put(domain, l);
                    }
                    l.add(s);
                    dirty = true;
                    Log.d("AdBlock", "进化规则 " + domain + " ## " + s);
                }
            }
        } catch (Throwable ignored) {
        }
        if (dirty) save();
    }

    public int ruleCount() {
        int n = 0;
        for (List<String> l : learned.values()) n += l.size();
        return n;
    }

    private boolean has(String domain, String sel) {
        List<String> l = learned.get(domain);
        return l != null && l.contains(sel);
    }

    private void load() {
        if (!file.exists()) return;
        BufferedReader r = null;
        try {
            r = new BufferedReader(new InputStreamReader(new FileInputStream(file), "UTF-8"));
            String line;
            while ((line = r.readLine()) != null) {
                String[] p = line.split("\t");
                if (p.length < 3) continue;
                List<String> l = learned.get(p[0]);
                if (l == null) {
                    l = new ArrayList<String>();
                    learned.put(p[0], l);
                }
                if (!l.contains(p[1])) l.add(p[1]);
                try {
                    counts.put(p[0] + "\t" + p[1], Integer.parseInt(p[2].trim()));
                } catch (Throwable ignored) {
                }
            }
        } catch (Throwable ignored) {
        } finally {
            try {
                if (r != null) r.close();
            } catch (Throwable ignored) {
            }
        }
    }

    private void save() {
        FileOutputStream out = null;
        try {
            out = new FileOutputStream(file);
            StringBuilder sb = new StringBuilder();
            for (String domain : learned.keySet()) {
                for (String s : learned.get(domain)) {
                    Integer c = counts.get(domain + "\t" + s);
                    sb.append(domain).append('\t').append(s).append('\t').append(c == null ? 3 : c).append('\n');
                }
            }
            out.write(sb.toString().getBytes("UTF-8"));
            dirty = false;
        } catch (Throwable ignored) {
        } finally {
            try {
                if (out != null) out.close();
            } catch (Throwable ignored) {
            }
        }
    }
}