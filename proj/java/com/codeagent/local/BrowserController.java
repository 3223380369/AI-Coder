package com.codeagent.local;

import android.os.Handler;
import android.os.Looper;
import android.webkit.CookieManager;
import android.webkit.WebChromeClient;
import android.webkit.WebSettings;
import android.webkit.WebView;
import android.webkit.WebViewClient;

import org.json.JSONArray;
import org.json.JSONObject;

import java.util.ArrayList;
import java.util.HashMap;
import java.util.List;
import java.util.Locale;
import java.util.Map;
import java.util.concurrent.ArrayBlockingQueue;
import java.util.concurrent.BlockingQueue;
import java.util.concurrent.TimeUnit;
import java.util.regex.Matcher;
import java.util.regex.Pattern;

/**
 * 内置浏览器控制器：AI 通过它进行联网搜索与网页正文提取。
 * 所有 WebView 操作都在主线程，阻塞式接口给后台 Agent 线程用。
 */
public class BrowserController {

    /** 单次搜索等待上限，由设置页控制（弱网/大内存机型可调大）。 */
    private volatile int searchTimeoutMs = 22000;
    private volatile int fetchTimeoutMs = 25000;
    /** 单页正文上限与 JS 抽取上限，由 Tuning 按机器下发，不再写死。 */
    private volatile int jsTextCap = 9000;
    private volatile int pageCap = 7000;

    /** 供 Agent 在设置变更后重新下发参数。 */
    public void setCaps(int jsTextCapChars, int pageChars) {
        jsTextCap = Math.max(2000, jsTextCapChars);
        pageCap = Math.max(500, pageChars);
    }

    private String textJs() {
        return JS_TEXT.replace("%CAP%", String.valueOf(jsTextCap));
    }

    /** 网页净化：广告拦截 + DOM 清理 + 规则进化。 */
    private AdBlock adBlock;
    private volatile boolean purifyOn = true;
    private volatile boolean purifyStrict = true;

    public void setPurify(AdBlock ab, boolean on, boolean strict) {
        adBlock = ab;
        purifyOn = on && ab != null;
        purifyStrict = strict;
    }

    public AdBlock adBlock() {
        return adBlock;
    }

    private static String domainOf(String url) {
        if (url == null) return "";
        try {
            java.net.URI u = java.net.URI.create(url);
            String h = u.getHost();
            return h == null ? "" : h.toLowerCase(java.util.Locale.US);
        } catch (Throwable t) {
            return "";
        }
    }

    public void setTimeouts(int searchMs, int fetchMs) {
        searchTimeoutMs = Math.max(8000, Math.min(60000, searchMs));
        fetchTimeoutMs = Math.max(8000, Math.min(60000, fetchMs));
    }

    public interface PageListener {
        void onPageStartedLoad(String url, String title);

        void onPageFinished(String url, String title);
    }

    // 按站点分派的选择器，取自公开项目 PocketOrca 的实测配置（Bing/百度/搜狗/DDG），
    // 命中失败再退回通用启发式，避免单一站点改版就整体失效。
    private static final String JS_SEARCH = "(function(){"
            + "function q(s,r){try{return Array.prototype.slice.call((r||document).querySelectorAll(s))}catch(e){return []}}"
            + "var host=location.hostname;"
            + "var conf={"
            + "'cn.bing.com':['li.b_algo','h2 a','.b_caption'],"
            + "'www.bing.com':['li.b_algo','h2 a','.b_caption'],"
            + "'www.baidu.com':['div.c-result','h3 a, h3','[class*=summary-text]'],"
            + "'www.sogou.com':['div.vrResult','h3.vr-tit a, h3 a','.text-summary'],"
            // 360 手机版：结果块是 div.r-results，链接是 m.so.com/jump?u=<真地址>。
            // 电脑版对无头请求回“访问异常页面”，手机版不拦，中文问句比必应准，和电脑端一套做法。
            + "'m.so.com':['div.r-results','h3 a','.res-desc, .summary, .res-comm-con p, p'],"
            + "'www.so.com':['li.res-list','h3 a','.res-desc, p'],"
            + "'lite.duckduckgo.com':['div.result','a.result__a','.result__snippet'],"
            + "'duckduckgo.com':['div.result, article[data-testid=result]','a.result__a, h2 a','.result__snippet']"
            + "};"
            + "var c=conf[host]||['li.b_algo, div.result, div.g, article[data-testid=result]','h2 a, h3 a, a','p'];"
            + "var items=q(c[0]);"
            + "if(!items.length)items=q('li.b_algo, div.result, div.g');"
            + "var out=[];"
            + "function clean(t){t=(t||'').replace(/\\s+/g,' ').trim();"
            // Bing 的 cite/url 块会把「域名+https://…+›路径」拼进标题，这里切掉
            + "var i=t.indexOf('http');if(i>0)t=t.substring(0,i);"
            + "t=t.replace(/^https?:\\/\\/\\S+/,'').replace(/^\\S+\\.(com|cn|net|org|io|gov|edu)(\\s|›).*$/,'').trim();"
            + "return t;}"
            + "for(var i=0;i<items.length&&out.length<10;i++){var li=items[i];"
            // 360 结果里混着「相关推荐 / 热搜」这类卡片，标题也像结果，直接跳过
            + "var cls=(li.className&&li.className.toString?li.className.toString():'');"
            + "if(/rel-rec|mohe-cool|g-card/.test(cls))continue;"
            + "var h=li.querySelector?li.querySelector('h2, h3, .b_algo h2, .vr-tit, .result__title'):null;"
            + "var a=(li.querySelector?li.querySelector(c[1]):null)||(h?h.querySelector('a'):null)||(li.querySelector?li.querySelector('a'):li);"
            + "if(!a)continue;"
            + "var t=clean(h&&h.innerText?h.innerText:(a.innerText||a.textContent||''));"
            + "if(!t&&h&&h.textContent)t=clean(h.textContent);"
            + "var u=a.href||'';"
            // 360 的跳转链：m.so.com/jump?u=<编码后的真地址>，真地址就在 u 参数里，直接解出来
            + "if(/so\\.com\\/(jump|link)/.test(u)){var m=u.match(/[?&]u=([^&]+)/);"
            + "if(m){try{var du=decodeURIComponent(m[1]);if(/^https?:/i.test(du))u=du;}catch(e){}}}"
            + "var p=(li.querySelector?li.querySelector(c[2]):null)||(li.querySelector?li.querySelector('p, .b_caption, .result__snippet, span'):null);"
            + "var s=clean(p?(p.innerText||p.textContent||''):'');"
            + "if(t.length<4)continue;"
            + "if(u.indexOf('http')===0)out.push({t:t,u:u,s:s});"
            + "}"
            + "return JSON.stringify(out);})()";
    /** 正文抽取：Readability 精简版（块打分 + 链接密度惩罚 + 父级累积），只留正文，去掉导航/推荐/广告。 */
    private static final String JS_TEXT = "(function(){try{"
            + "var UN=/-ad-|banner|breadcrumbs|combx|comment|community|cover-wrap|disqus|extra|footer|gdpr|header|legends|menu|related|remark|replies|rss|shoutbox|sidebar|skyscraper|social|sponsor|supplemental|ad-break|agegate|pagination|pager|popup/i;"
            + "var OK=/and|article|body|column|content|main|mathjax|shadow/i;"
            + "var POS=/article|body|content|entry|hentry|h-entry|main|page|post|text|blog|story|正文|内容/i;"
            + "var NEG=/-ad-|hidden|banner|combx|comment|contact|footer|gdpr|masthead|meta|outbrain|promo|related|scroll|share|shoutbox|sidebar|skyscraper|sponsor|shopping|tags|widget|推荐|广告/i;"
            + "function sig(el){var s=(el.className&&el.className.toString?el.className.toString():'')+' '+(el.id||'');return s;}"
            + "function ld(el){var tot=(el.innerText||'').length;if(!tot)return 1;var as=el.querySelectorAll('a'),n=0;"
            + "for(var i=0;i<as.length;i++)n+=(as[i].innerText||'').length;return Math.min(1,n/Math.max(tot,1));}"
            // 第一步：剔除明显的非正文容器（Readability 的 unlikelyCandidates）
            + "var all=document.querySelectorAll('div,section,aside,footer,header,nav,ul');"
            + "for(var i=all.length-1;i>=0;i--){var e=all[i];var sg=sig(e);"
            + "if(UN.test(sg)&&!OK.test(sg)){try{if(e.parentNode)e.parentNode.removeChild(e);}catch(x){}}}"
            + "var blocks=document.querySelectorAll('section,h2,h3,h4,h5,h6,p,td,pre');"
            + "var map=new Map();"
            + "function score(el){var t=(el.innerText||'').trim();if(t.length<25)return 0;"
            + "var s=1+(t.match(/[,，]/g)||[]).length+Math.min(3,Math.floor(t.length/100));"
            + "var sg=sig(el);if(POS.test(sg))s+=25;if(NEG.test(sg))s-=25;"
            + "s*=(1-Math.min(0.9,ld(el)));return s;}"
            + "for(var i=0;i<blocks.length;i++){var b=blocks[i];var s=score(b);if(s<=0)continue;"
            + "var p=b.parentElement,k=0;while(p&&k<3){map.set(p,(map.get(p)||0)+(k===0?s:(k===1?s/2:s/3)));p=p.parentElement;k++;}}"
            + "var best=null,bs=-1;"
            + "map.forEach(function(v,k){var t=(k.innerText||'').trim();if(t.length<120)return;"
            + "var s2=v*(1-Math.min(0.8,ld(k)));if(s2>bs){bs=s2;best=k;}});"
            // 第二步：合并同分兄弟节点（正文常被拆成多个并列 div）
            + "var parts=[];"
            + "if(best){parts.push(best.innerText);var sib=best.parentElement?best.parentElement.children:null;"
            + "if(sib){for(var j=0;j<sib.length;j++){var n=sib[j];if(n===best)continue;"
            + "var t=(n.innerText||'').trim();var sc=score(n);"
            + "if(sc>=bs*0.2||(t.length>80&&ld(n)<0.25)||(t.length<80&&t.length>0&&ld(n)===0&&/[.。!！?？]$/.test(t)))parts.push(t);}}}"
            + "var out=parts.join('\\n');"
            + "if(out.replace(/\\s/g,'').length<500){out=document.body?document.body.innerText:'';}"
            + "out=(out||'').replace(/\\n{3,}/g,'\\n\\n').trim();"
            + "if(out.length>%CAP%)out=out.substring(0,%CAP%);return out;"
            + "}catch(e){try{return document.body?document.body.innerText:''}catch(x){return ''}}})()";

    private final WebView web;
    private final Handler ui = new Handler(Looper.getMainLooper());
    /** 抓取串行锁：内核同一时刻只能服务一个抓取请求，见 runAndExtract 注释。 */
    private final Object fetchLock = new Object();

    private volatile BlockingQueue<String> pendingQ;
    /** 请求序号 / 当前页面实际属于哪个请求：用来丢弃「上一个请求超时后才加载完」的页面。 */
    private volatile int reqGen = 0;
    private volatile int loadGen = 0;
    private volatile String pendingMode = "text";
    private volatile boolean delivered = false;
    private volatile PageListener pageListener;
    private volatile String currentUrl = "";
    private volatile String currentTitle = "";

    public BrowserController(WebView web) {
        this.web = web;
        WebSettings s = web.getSettings();
        s.setJavaScriptEnabled(true);
        s.setDomStorageEnabled(true);
        s.setDatabaseEnabled(true);
        s.setUserAgentString(Util.UA);
        s.setLoadWithOverviewMode(true);
        s.setUseWideViewPort(true);
        s.setAllowFileAccess(false);
        s.setCacheMode(WebSettings.LOAD_DEFAULT);
        // http 页里的 https 资源默认会被拦，很多老站点会白屏；这里默认放行（可在设置里关），
        // 代价是页面能用明文子资源，所以设置页会把这条风险写清楚，而不是悄悄放开。
        boolean mixed = true;
        try {
            android.content.Context cc = App.ctx();
            if (cc != null) mixed = new Prefs(cc).b("web_mixed_content", true);
        } catch (Throwable ignored) {
        }
        s.setMixedContentMode(mixed ? WebSettings.MIXED_CONTENT_ALWAYS_ALLOW
                : WebSettings.MIXED_CONTENT_NEVER_ALLOW);
        s.setSupportZoom(true);
        s.setBuiltInZoomControls(true);
        s.setDisplayZoomControls(false);
        if (android.os.Build.VERSION.SDK_INT >= 21) {
            boolean tpc = true;
            try {
                android.content.Context cc = App.ctx();
                if (cc != null) tpc = new Prefs(cc).b("web_third_party_cookie", true);
            } catch (Throwable ignored) {
            }
            CookieManager.getInstance().setAcceptThirdPartyCookies(web, tpc);
        }
        web.setWebChromeClient(new WebChromeClient() {
            // 广告常用 window.open 弹新窗；这里一律拒绝
            @Override
            public boolean onCreateWindow(WebView v, boolean dialog, boolean userGesture,
                                          android.os.Message resultMsg) {
                return false;
            }
        });
        // 禁止任何自动下载（下载站/广告常借此推安装包）
        web.setDownloadListener(null);
        web.setWebViewClient(new WebViewClient() {
            @Override
            public boolean shouldOverrideUrlLoading(WebView v, String url) {
                // 只允许 http/https；拦截 intent://、market://、taobao:// 这类跳转
                if (url == null) return true;
                String low = url.toLowerCase(java.util.Locale.US);
                return !(low.startsWith("http://") || low.startsWith("https://"));
            }

            @Override
            public android.webkit.WebResourceResponse shouldInterceptRequest(WebView v,
                                                                            android.webkit.WebResourceRequest req) {
                try {
                    if (purifyOn && req != null && adBlock != null && adBlock.blocked(req.getUrl().toString())) {
                        return new android.webkit.WebResourceResponse("text/plain", "utf-8",
                                new java.io.ByteArrayInputStream(new byte[0]));
                    }
                } catch (Throwable ignored) {
                }
                return null;
            }

            @Override
            public void onPageCommitVisible(WebView v, String url) {
                injectPurify(v, url);
            }

            @Override
            public void onPageStarted(WebView v, String url, android.graphics.Bitmap favicon) {
                currentUrl = url;
                PageListener l = pageListener;
                if (l != null) l.onPageStartedLoad(url, "");
            }

            @Override
            public void onPageFinished(WebView v, String url) {
                currentUrl = url;
                injectPurify(v, url);
                collectHits(v, url);
                PageListener l = pageListener;
                if (l != null) l.onPageFinished(url, v.getTitle());
                BlockingQueue<String> q = pendingQ;
                if (q != null && !delivered && loadGen == reqGen) {
                    delivered = true;
                    extract(q, pendingMode);
                } else if (q != null && loadGen != reqGen) {
                    App.append("debug_search.txt", "[浏览] 丢弃过期页面回调（请求 #" + reqGen
                            + "，该页属于 #" + loadGen + "）：" + Util.truncate(url, 120));
                }
            }

            @Override
            public void onReceivedError(WebView v, int errorCode, String description, String failingUrl) {
                PageListener l = pageListener;
                if (l != null) l.onPageFinished(failingUrl, "加载失败：" + description);
                BlockingQueue<String> q = pendingQ;
                if (q != null && !delivered && loadGen == reqGen) {
                    delivered = true;
                    q.offer("");
                }
            }
        });
    }

    public WebView view() {
        return web;
    }

    /** 页面可见时注入净化脚本（可重复调用，脚本内部有幂等守卫）。 */
    private void injectPurify(WebView v, String url) {
        if (!purifyOn || adBlock == null) return;
        String dom = domainOf(url);
        if (dom.length() == 0) return;
        try {
            v.evaluateJavascript(adBlock.js(dom, purifyStrict), null);
        } catch (Throwable ignored) {
        }
    }

    /** 页面加载完读回命中统计，交给 AdBlock 做规则进化。 */
    private void collectHits(final WebView v, String url) {
        if (!purifyOn || adBlock == null) return;
        final String dom = domainOf(url);
        if (dom.length() == 0) return;
        v.postDelayed(new Runnable() {
            @Override
            public void run() {
                try {
                    v.evaluateJavascript(AdBlock.statsJs(), new android.webkit.ValueCallback<String>() {
                        @Override
                        public void onReceiveValue(String s) {
                            try {
                                if (s != null && s.length() > 4) adBlock.learn(dom, unquote(s));
                            } catch (Throwable ignored) {
                            }
                        }
                    });
                } catch (Throwable ignored) {
                }
            }
        }, 700);
    }

    /** evaluateJavascript 返回的是 JSON 字符串字面量，这里还原成原文。 */
    private static String unquote(String s) {
        String t = s.trim();
        if (t.startsWith("\"") && t.endsWith("\"") && t.length() >= 2) {
            t = t.substring(1, t.length() - 1);
            t = t.replace("\\\"", "\"").replace("\\\\", "\\")
                    .replace("\\n", "").replace("\\r", "");
        }
        return t;
    }

    /** 搜索结果净化：去追踪参数、丢掉标着「广告/赞助」的条目。 */
    private List<String[]> filterItems(List<String[]> items) {
        List<String[]> out = new ArrayList<String[]>();
        if (items == null) return out;
        HashMap<String, Integer> perHost = new HashMap<String, Integer>();
        java.util.HashSet<String> seen = new java.util.HashSet<String>();
        for (String[] it : items) {
            if (it == null || it.length < 2 || it[1] == null) continue;
            String u = fixResultUrl(AdBlock.cleanUrl(it[1]));
            if (u == null || !u.startsWith("http")) continue;
            if (!seen.add(u)) continue;          // 同一条结果被多个块重复抓到时只留一次
            if (purifyOn && adBlock != null && adBlock.blocked(u)) continue;
            String head = (it[0] == null ? "" : it[0]);
            String body = it.length > 2 && it[2] != null ? it[2] : "";
            String probe = (head + " " + body).toLowerCase(java.util.Locale.US);
            if (purifyOn && purifyStrict && (probe.contains("广告") || probe.contains("赞助")
                    || probe.contains("推广") || probe.contains("sponsored"))) {
                App.append("debug_search.txt", "  dropAd=" + Util.truncate(head, 40));
                continue;
            }
            // 同一站点最多留 2 条，避免内容农场刷屏；但 GitHub/Stack Overflow 天然同域，
            // 要按 owner/repo、questions/<id> 细分，否则一次搜索只剩 2 条仓库/问答。
            String host = domainOf(u);
            String key = dupKey(u, host);
            Integer n = perHost.get(key);
            int cnt = n == null ? 0 : n;
            if (cnt >= 2) {
                App.append("debug_search.txt", "  dropDupDomain=" + key);
                continue;
            }
            perHost.put(key, cnt + 1);
            it[1] = u;
            out.add(it);
        }
        return out;
    }

    /** 去重用的“站点+仓库/问答”键：GitHub 按 owner/repo，SO 按 questions/<id>，其余按域名。 */
    private static String dupKey(String url, String host) {
        try {
            String p = url;
            int q = p.indexOf('?');
            if (q > 0) p = p.substring(0, q);
            int s = p.indexOf("://");
            if (s > 0) p = p.substring(s + 3);
            int slash = p.indexOf('/');
            if (slash < 0) return host;
            String path = p.substring(slash + 1);
            String[] seg = path.split("/");
            if (host.endsWith("github.com")) {
                return host + "/" + (seg.length > 0 ? seg[0] : "") + "/"
                        + (seg.length > 1 ? seg[1] : "");
            }
            if (host.endsWith("stackoverflow.com")) {
                return host + "/" + (seg.length > 0 ? seg[0] : "") + "/"
                        + (seg.length > 1 ? seg[1] : "");
            }
            return host;
        } catch (Throwable t) {
            return host;
        }
    }

    public void setPageListener(PageListener l) {
        pageListener = l;
    }

    /** 按目标站点选 UA：手机版站点（360 的 m.so.com 等）必须给手机 UA，否则拿回反爬页。 */
    private void applyUa(String url) {
        try {
            String ua = Util.UA;
            if (url != null && (url.contains("m.so.com") || url.contains("so.com/s?")
                    || url.contains("m.baidu.com") || url.contains("m.sogou.com"))) {
                ua = Util.UA_MOBILE;
            }
            WebSettings st = web.getSettings();
            if (!ua.equals(st.getUserAgentString())) st.setUserAgentString(ua);
        } catch (Throwable ignored) {
        }
    }

    public void loadVisible(final String url) {
        ui.post(new Runnable() {
            @Override
            public void run() {
                try {
                    applyUa(url);
                    web.loadUrl(url);
                } catch (Throwable ignored) {
                }
            }
        });
    }

    public void goBack() {
        ui.post(new Runnable() {
            @Override
            public void run() {
                if (web.canGoBack()) web.goBack();
            }
        });
    }

    public void goForward() {
        ui.post(new Runnable() {
            @Override
            public void run() {
                if (web.canGoForward()) web.goForward();
            }
        });
    }

    public void reload() {
        ui.post(new Runnable() {
            @Override
            public void run() {
                web.reload();
            }
        });
    }

    public void stop() {
        ui.post(new Runnable() {
            @Override
            public void run() {
                web.stopLoading();
            }
        });
    }

    public String getCurrentUrl() {
        return currentUrl;
    }

    /** 后台线程调用：搜索并返回整理好的结果文本。 */
    public String searchBlocking(String query, String engine, int maxN) {
        List<String[]> items = searchItems(query, engine, maxN);
        if (items.isEmpty()) {
            return "（搜索没有返回可用结果，可能是网络受限或页面结构变化。可以换关键词或直接给 URL 用 FETCH。）";
        }
        StringBuilder sb = new StringBuilder();
        sb.append("搜索引擎 ").append(engine).append(" 关键词「").append(query).append("」结果：\n");
        int n = 0;
        for (String[] it : items) {
            if (n >= maxN) break;
            n++;
            sb.append(n).append(". ").append(it[0]).append("\n");
            sb.append("   ").append(it[1]).append("\n");
            if (it[2] != null && it[2].length() > 0) {
                sb.append("   ").append(Util.truncate(it[2], 260)).append("\n");
            }
        }
        return sb.toString();
    }

    /** 结构化搜索结果：{标题, 链接, 摘要}。 */
    public List<String[]> searchItems(String query, String engine, int maxN) {
        // 这几条是「接口型」源：返回 JSON/XML，不是搜索结果页。
        // 以前只有 github 走对了路，hn/so/searx/githubrel 会被塞进 WebView 当网页解析，
        // 一条都解不出来，接着又退回必应 HTML 解析 —— 用户选了 HN 实际搜的是必应。
        // 现在统一走各自的接口实现，普通搜索和深度研究是同一条解析路径。
        if ("github".equals(engine) || "githubrel".equals(engine) || "searx".equals(engine)
                || "hn".equals(engine) || "so".equals(engine)) {
            List<String[]> api = httpSearchItems(query, engine, maxN);
            if (!api.isEmpty()) return api;
            App.append("debug_search.txt", "[搜索] " + engine + " 接口源无结果，回退网页解析");
        }
        String url = searchUrl(query, engine);
        String res = runAndExtract(url, "search", searchTimeoutMs);
        List<String[]> items = parseJsonItems(res);
        App.append("debug_search.txt", "[搜索] q=" + query + " engine=" + engine + "\n  url=" + url
                + "\n  webviewRawLen=" + (res == null ? 0 : res.length())
                + "\n  webviewRaw=" + Util.truncate(res == null ? "" : res.replace('\n', ' '), 500)
                + "\n  webviewItems=" + items.size());
        if (items.isEmpty()) {
            try {
                String html = Util.httpGetChecked(url, null, 15000, 900000);
                items = parseHtmlResults(html);
                App.append("debug_search.txt", "  httpFallbackHtmlLen=" + (html == null ? 0 : html.length())
                        + " httpItems=" + items.size());
            } catch (Throwable t) {
                App.append("debug_search.txt", "  httpFallbackFailed=" + t);
            }
        }
        StringBuilder one = new StringBuilder("  items:");
        for (String[] it : items) {
            one.append("\n    - ").append(Util.truncate(it[0], 80)).append(" | ").append(it[1]);
        }
        App.append("debug_search.txt", one.toString());
        return filterItems(items);
    }

    /** 后台线程调用：抓取网页正文（已去除广告位与页面噪音）。 */
    public String fetchBlocking(String url) {
        String blocked = Guard.reason(url);
        if (blocked != null) {
            App.append("debug_guard.txt", "[Guard] FETCH 被拦截：" + url + " ← " + blocked);
            return "（已拦截：这个地址不允许抓取 — " + blocked
                    + "。只允许 http/https 的公网页面，不能访问手机自身接口或局域网设备。）";
        }
        String clean = AdBlock.cleanUrl(url);
        String res = runAndExtract(clean, "text", fetchTimeoutMs);
        String text = res == null ? "" : res.trim();
        if (text.length() < 200) {
            try {
                String html = Util.httpGetChecked(clean, null, fetchTimeoutMs, 1200000);
                String t = Util.htmlToText(html);
                if (t.length() > text.length()) text = t;
            } catch (Throwable ignored) {
            }
        }
        if (text.length() == 0) return "（页面抓取失败，可能是超时或被拦截。）";
        if (purifyOn) text = stripJunk(text);
        return Util.truncate(text, pageCap);
    }

    /** 导航条/面包屑/纯符号行：首页 > 分类 > 正文、栏目 | 栏目 | 栏目 之类。 */
    static boolean looksLikeNavLine(String s) {
        int sep = 0;
        for (int i = 0; i < s.length(); i++) {
            char ch = s.charAt(i);
            if (ch == '|' || ch == '>' || ch == '»' || ch == '/' || ch == '·' || ch == '›') sep++;
        }
        if (sep == 0) return false;
        if (s.contains("首页") || s.contains("导航") || s.contains("栏目") || s.contains("当前位置")) return true;
        if (sep >= 3 && s.length() <= 45) {
            // 导航串的特征是「切成好几段、每段都很短」（首页 / 分类 / 正文）。
            // 以前只看分隔符数量和总长，像 if (a/b/c) return x; 这种代码行、
            // 以及含路径的短句都会被误当导航删掉。
            String[] segs = s.split("[|>»/·›]+");
            int nonEmpty = 0, total = 0;
            for (String sg : segs) {
                String t = sg.trim();
                if (t.length() > 0) {
                    nonEmpty++;
                    total += t.length();
                }
            }
            if (nonEmpty >= 3 && total / Math.max(1, nonEmpty) <= 12) return true;
        }
        return s.matches("^[\\s\\d\\-—|>»/·]+$");
    }

    /** 去掉正文里的导航/推广/版权等噪音行，降低喂给模型的垃圾量。 */
    static String stripJunk(String text) {
        String[] junk = {"广告", "赞助", "推广", "下载客户端", "下载App", "打开App", "扫码", "扫一扫",
                "关注公众号", "微信公众号", "点击查看更多", "相关推荐", "热门推荐", "猜你喜欢",
                "版权所有", "免责声明", "举报", "责任编辑", "免责", "Copyright", "All Rights Reserved",
                "登录后", "注册后", "立即下载", "领红包", "优惠券",
                // 中文站点高频的“垃圾行”特征：导流、拉新、软广、评论区诱导
                "下载APP", "APP内打开", "打开APP", "继续阅读", "展开全文", "阅读全文",
                "关注我们", "订阅", "加入社群", "加微信", "微信号", "QQ群", "客服",
                "点赞", "收藏", "转发", "分享到", "评论区的", "小编", "点击关注",
                "限时优惠", "立即购买", "立即抢购", "免费领取", "扫码领取",
                "免责条款", "版权归", "转载请注明", "本文来自", "投稿",
                "上一篇", "下一篇", "返回顶部", "网站地图", "关于我们", "联系我们"};
        StringBuilder sb = new StringBuilder();
        String lastKept = "";
        String[] lines = text.split("\n");
        for (String ln : lines) {
            String s = ln.trim();
            if (s.length() == 0) {
                if (sb.length() > 0 && sb.charAt(sb.length() - 1) != '\n') sb.append('\n');
                continue;
            }
            boolean drop = false;
            if (s.length() <= 40) {
                for (String j : junk) {
                    if (s.contains(j)) {
                        drop = true;
                        break;
                    }
                }
            }
            if (!drop && s.length() <= 80 && looksLikeNavLine(s)) drop = true;
            if (!drop && s.equals(lastKept)) {
                // 连续重复的行（标题在正文里被重复两三遍）只留一次。
                // 以前每行都对整个累积串做一次 lastIndexOf + substring，页面一长就是平方级，
                // 抓长文档时抽取会明显变慢；记一个「上一行保留了什么」就够了。
                drop = true;
            }
            if (!drop) {
                sb.append(s).append('\n');
                lastKept = s;
            }
        }
        return sb.toString();
    }

    public static String searchUrl(String query, String engine) {
        String q = Util.urlEncode(query);
        if ("baidu".equals(engine)) return "https://www.baidu.com/s?wd=" + q + "&rn=10";
        if ("ddg".equals(engine)) return "https://lite.duckduckgo.com/lite/?q=" + q;
        if ("sogou".equals(engine)) return "https://www.sogou.com/web?query=" + q;
        // 360：移动页返回的是 m.so.com/jump?u=<真实地址> 的跳转链，条目结构也比必应简单，
        // 中文结果覆盖比 DDG 好，且不需要科学上网；解析时会把 u= 解开成真实 URL。
        if ("so360".equals(engine)) return "https://m.so.com/s?q=" + q;
        // 开源/技术社区：直接走公开 JSON API，不经过搜索引擎，也不再受「结果页被反爬」影响。
        if ("hn".equals(engine)) return "https://hn.algolia.com/api/v1/search?hitsPerPage=10&query=" + q;
        if ("so".equals(engine)) {
            return "https://api.stackexchange.com/2.2/search/advanced?order=desc&sort=relevance&pagesize=10&site=stackoverflow&q=" + q;
        }
        if ("bing2".equals(engine)) return "https://cn.bing.com/search?q=" + q + "&count=10&first=11";
        // 必应 RSS：一次给 10 条、纯 XML 不用解析网页，也没有 WebView 的取数限制，
        // 是现在唯一能稳定拿到的「一页十条」来源，用来把候选池从 5 条撑开。
        if ("bingrss".equals(engine)) return "https://cn.bing.com/search?q=" + q + "&format=rss";
        return "https://cn.bing.com/search?q=" + q + "&count=10";
    }

    /**
     * 纯 HTTP 搜索（不碰 WebView，可以多线程并发调用）。
     * WebView 是单实例、pendingQ 是共享字段，并发会互相抢结果，所以并行路线只能走这里。
     */
    public List<String[]> httpSearchItems(String query, String engine, int maxN) {
        if ("searx".equals(engine)) {
            try {
                return filterItems(searxItems(query, maxN));
            } catch (Throwable t) {
                return new ArrayList<String[]>();
            }
        }
        if ("github".equals(engine)) {
            try {
                return filterItems(githubItems(query, maxN));
            } catch (Throwable t) {
                return new ArrayList<String[]>();
            }
        }
        if ("githubrel".equals(engine)) {
            try {
                return filterItems(githubReleaseItems(query, maxN));
            } catch (Throwable t) {
                return new ArrayList<String[]>();
            }
        }
        if ("hn".equals(engine)) {
            try {
                return filterItems(hnItems(query, maxN));
            } catch (Throwable t) {
                return new ArrayList<String[]>();
            }
        }
        if ("so".equals(engine)) {
            try {
                return filterItems(stackItems(query, maxN));
            } catch (Throwable t) {
                return new ArrayList<String[]>();
            }
        }
        String url = searchUrl(query, engine);
        try {
            String html = Util.httpGetChecked(url, null, 15000, 900000);
            List<String[]> items = "bingrss".equals(engine) ? parseRssItems(html) : parseHtmlResults(html);
            // 记一下 DDG 这条线是不是通的：拿到页面就说明可达（哪怕是反爬页），超时才记不可达。
            // 研究流水线据此决定要不要每轮并发 DDG，避免在连不通的网络里白等超时。
            if ("ddg".equals(engine)) {
                try {
                    android.content.Context c2 = App.ctx();
                    if (c2 != null) new Prefs(c2).setB("ddg_ok", html != null && html.length() > 2000);
                } catch (Throwable ignored) {
                }
            }
            App.append("debug_search.txt", "[HTTP并行] engine=" + engine + " q=" + query
                    + " htmlLen=" + (html == null ? 0 : html.length()) + " items=" + items.size());
            return filterItems(items);
        } catch (Throwable t) {
            App.append("debug_search.txt", "[HTTP并行失败] engine=" + engine + " q=" + query + " " + t);
            return new ArrayList<String[]>();
        }
    }

    /**
     * 自检专用：不依赖 WebView 的纯 HTTP 搜索（和并行路线同一套 URL/解析），
     * 用来回答“搜索到底通不通、每个引擎真能出几条”。
     */
    public static List<String[]> httpSearch(String query, String engine, int maxN) {
        List<String[]> out = new ArrayList<String[]>();
        try {
            String url = searchUrl(query, engine);
            List<String[]> raw;
            String body = null;
            if ("hn".equals(engine)) {
                raw = hnItems(query, maxN);          // 返回 JSON，不能按网页正则解析
            } else if ("so".equals(engine)) {
                raw = stackItems(query, maxN);
            } else if ("github".equals(engine)) {
                raw = githubItems(query, maxN);      // 自带 API，不走网页
            } else if ("githubrel".equals(engine)) {
                raw = githubReleaseItems(query, maxN);
            } else if ("searx".equals(engine)) {
                raw = searxItems(query, maxN);
            } else {
                body = Util.httpGetChecked(url, null, 15000, 900000);
                raw = "bingrss".equals(engine) ? parseRssItems(body) : parseSearchHtml(body);
            }
            java.util.Set<String> seen = new java.util.HashSet<String>();
            for (String[] it : raw) {
                if (it == null || it[1] == null || !it[1].startsWith("http")) continue;
                if (!seen.add(it[1])) continue;
                out.add(it);
                if (out.size() >= maxN) break;
            }
            App.append("debug_search.txt", "[自检搜索] engine=" + engine + " q=" + query
                    + " htmlLen=" + (body == null ? 0 : body.length()) + " items=" + out.size());
        } catch (Throwable t) {
            App.append("debug_search.txt", "[自检搜索失败] engine=" + engine + " q=" + query + " " + t);
        }
        return out;
    }


    /**
     * Hacker News（Algolia 公开 API）：技术讨论/踩坑经验，不需要 Key。
     * 返回 {title, url, "HN · 点数 · 评论数"}，Ask HN 这类没有外链的退回讨论页本身。
     */
    private static List<String[]> hnItems(String query, int maxN) throws Exception {
        List<String[]> out = new ArrayList<String[]>();
        String body = Util.httpGet(searchUrl(query, "hn"), null, 15000, 900000);
        JSONObject o = new JSONObject(body);
        JSONArray hits = o.optJSONArray("hits");
        if (hits == null) {
            App.append("debug_search.txt", "[社区] HN 无 hits：" + Util.truncate(body, 200));
            return out;
        }
        for (int i = 0; i < hits.length() && out.size() < maxN; i++) {
            JSONObject h = hits.optJSONObject(i);
            if (h == null) continue;
            String title = h.optString("title", h.optString("story_title", ""));
            if (title.length() == 0) continue;
            String url = h.optString("url", "");
            if (url.length() == 0 && h.optString("objectID").length() > 0) {
                url = "https://news.ycombinator.com/item?id=" + h.optString("objectID");
            }
            if (!url.startsWith("http")) continue;
            out.add(new String[]{title, url, "HN · " + h.optInt("points", 0) + " 点 · "
                    + h.optInt("num_comments", 0) + " 评论"});
        }
        App.append("debug_search.txt", "[社区] HN q=" + query + " items=" + out.size());
        return out;
    }

    /** Stack Overflow（StackExchange 公开 API）：代码报错/API 用法这类问题的实证来源。 */
    private static List<String[]> stackItems(String query, int maxN) throws Exception {
        List<String[]> out = new ArrayList<String[]>();
        String body = Util.httpGet(searchUrl(query, "so"), null, 15000, 900000);
        JSONObject o = new JSONObject(body);
        if (o.optString("error_message", "").length() > 0) {
            App.append("debug_search.txt", "[社区] SO 返回错误：" + o.optString("error_message"));
        }
        JSONArray arr = o.optJSONArray("items");
        if (arr == null) return out;
        for (int i = 0; i < arr.length() && out.size() < maxN; i++) {
            JSONObject it = arr.optJSONObject(i);
            if (it == null) continue;
            String title = Util.htmlToText(it.optString("title", ""));
            String url = it.optString("link", "");
            if (title.length() == 0 || !url.startsWith("http")) continue;
            String tags = "";
            JSONArray tg = it.optJSONArray("tags");
            if (tg != null) {
                for (int j = 0; j < tg.length() && j < 4; j++) {
                    tags += (j == 0 ? "" : " · ") + tg.optString(j);
                }
            }
            out.add(new String[]{title, url, "Stack Overflow"
                    + (it.optBoolean("is_answered") ? " · 已采纳回答" : " · 暂无采纳答案")
                    + (tags.length() > 0 ? " · " + tags : "")});
        }
        App.append("debug_search.txt", "[社区] SO q=" + query + " items=" + out.size());
        return out;
    }

    /**
     * SearXNG 兼容搜索：直接打 /search?q=…&format=json，解析 results 里的 title/url/content。
     * 地址来自设置页（默认 http://127.0.0.1:8080），可以接自建实例或局域网设备；
     * 这条路不过 WebView，能并发，也不受「页面被拦」的影响。
     */
    private static List<String[]> searxItems(String query, int maxN) {
        List<String[]> out = new ArrayList<String[]>();
        String base = "http://127.0.0.1:8080";
        try {
            android.content.Context c = App.ctx();
            if (c != null) {
                String b = new Prefs(c).str("searx_base", "");
                if (b != null && b.trim().length() > 0) base = b.trim();
            }
        } catch (Throwable ignored) {
        }
        if (base.endsWith("/")) base = base.substring(0, base.length() - 1);
        String url = base + "/search?q=" + Util.urlEncode(query) + "&format=json&language=zh-CN";
        try {
            HashMap<String, String> hdr = new HashMap<String, String>();
            hdr.put("Accept", "application/json");
            String body = Util.httpGet(url, hdr, 15000, 700000);
            JSONObject root = new JSONObject(body);
            JSONArray arr = root.optJSONArray("results");
            for (int i = 0; arr != null && i < arr.length() && out.size() < maxN; i++) {
                JSONObject it = arr.optJSONObject(i);
                if (it == null) continue;
                String u = it.optString("url");
                if (u == null || !u.startsWith("http")) continue;
                String title = it.optString("title");
                String content = it.optString("content");
                out.add(new String[]{title, u, content});
            }
            App.append("debug_search.txt", "[SearXNG] q=" + query + " url=" + url
                    + " items=" + out.size());
        } catch (Throwable t) {
            App.append("debug_search.txt", "[SearXNG失败] " + url + " " + t);
        }
        return out;
    }


    /** GitHub 仓库搜索：直接走官方 API，结构化返回 {标题, 链接, 摘要}。 */
    private static List<String[]> githubItems(String query, int maxN) {
        List<String[]> out = new ArrayList<String[]>();
        try {
            HashMap<String, String> hdr = new HashMap<String, String>();
            hdr.put("Accept", "application/vnd.github+json");
            String body = Util.httpGet("https://api.github.com/search/repositories?q="
                    + Util.urlEncode(query) + "&sort=stars&per_page=" + Math.min(maxN, 8),
                    hdr, 15000, 600000);
            JSONObject root = new JSONObject(body);
            JSONArray items = root.optJSONArray("items");
            for (int i = 0; items != null && i < items.length() && out.size() < maxN; i++) {
                JSONObject it = items.getJSONObject(i);
                String name = it.optString("full_name");
                String desc = it.optString("description");
                String extra = "★" + it.optInt("stargazers_count") + " · " + it.optString("language");
                out.add(new String[]{name + "  " + extra, it.optString("html_url"), desc});
            }
        } catch (Throwable ignored) {
        }
        return out;
    }

    /**
     * GitHub 一手源：先用仓库搜索锁定项目，再读它自己的 releases。
     * 版本号、发布日期这类问题的答案就写在 release 的 tag / published_at 里，比任何二手文章都硬。
     */
    private static List<String[]> githubReleaseItems(String query, int maxN) {
        List<String[]> out = new ArrayList<String[]>();
        HashMap<String, String> hdr = new HashMap<String, String>();
        hdr.put("Accept", "application/vnd.github+json");
        String repo = null;
        boolean official = false;
        try {
            String body = Util.httpGet("https://api.github.com/search/repositories?q="
                    + Util.urlEncode(query) + "&sort=stars&per_page=5", hdr, 15000, 600000);
            JSONArray items = new JSONObject(body).optJSONArray("items");
            String qtok = query == null ? "" : query.toLowerCase(Locale.US).trim();
            for (int i = 0; items != null && i < items.length(); i++) {
                JSONObject it = items.getJSONObject(i);
                String full = it.optString("full_name");
                int stars = it.optInt("stargazers_count");
                boolean archived = it.optBoolean("archived");
                String homepage = it.optString("homepage", "").toLowerCase(Locale.US);
                JSONObject owner = it.optJSONObject("owner");
                String login = owner == null ? "" : owner.optString("login", "").toLowerCase(Locale.US);
                String otype = owner == null ? "" : owner.optString("type", "");
                // 至少 200 星、非归档；再看归属：组织/用户名就是这个词，或主页域名含这个词。
                // 只按星数挑，会把「某个人整理的同名仓库」当成官方发布页。
                if (full.length() > 0 && !archived && stars >= 200) {
                    repo = full;
                    String art = full.indexOf('/') > 0 ? full.substring(0, full.indexOf('/')).toLowerCase(Locale.US) : "";
                    boolean nameHit = qtok.length() > 0 && full.toLowerCase(Locale.US).contains(qtok);
                    boolean ownerHit = qtok.length() > 0 && (login.equals(qtok) || art.equals(qtok));
                    boolean homeHit = qtok.length() > 0 && homepage.contains(qtok);
                    official = "Organization".equalsIgnoreCase(otype) && nameHit && (ownerHit || homeHit);
                    break;
                }
            }
        } catch (Throwable t) {
            App.append("debug_search.txt", "[githubrel] 仓库搜索失败 " + t);
        }
        if (repo == null) return out;
        try {
            String rel = Util.httpGet("https://api.github.com/repos/" + repo + "/releases?per_page=5",
                    hdr, 15000, 600000);
            JSONArray arr = new JSONArray(rel);
            for (int i = 0; i < arr.length() && out.size() < maxN; i++) {
                JSONObject r = arr.getJSONObject(i);
                String tag = r.optString("tag_name");
                String name = r.optString("name");
                String pub = r.optString("published_at");
                if (pub.length() > 10) pub = pub.substring(0, 10);
                String url = r.optString("html_url");
                String bodyText = Util.htmlToText(r.optString("body")).replace("\n", " ").trim();
                out.add(new String[]{repo + " " + (name.length() > 0 ? name : tag) + "（" + pub + "）"
                        + (official ? "" : "（未验证为官方仓库）"),
                        url, Util.truncate(bodyText, 500)});
            }
            App.append("debug_search.txt", "[githubrel] repo=" + repo + " official=" + official
                    + " releases=" + out.size());
        } catch (Throwable t) {
            App.append("debug_search.txt", "[githubrel] releases 读取失败 " + t);
        }
        return out;
    }

    private String runAndExtract(String url, String mode, long timeoutMs) {
        // 浏览器内核只有一个实例，「等待结果的队列」和「取哪种内容」都是共用字段。
        // 研究流水线与文档抓取、工具里的抓网页可能同时发起，谁后写谁就把前一个顶掉，
        // 表现为「抓 A 页面却拿回 B 页面的正文」。这里串行化：后来的排队，不乱序。
        synchronized (fetchLock) {
            final BlockingQueue<String> q = new ArrayBlockingQueue<>(1);
            final int my = ++reqGen;
            pendingMode = mode;
            delivered = false;
            pendingQ = q;
            notifyBusy(true, url);
            ui.post(new Runnable() {
                @Override
                public void run() {
                    try {
                        web.stopLoading();
                        loadGen = my;
                        applyUa(url);
                        web.loadUrl(url);
                    } catch (Throwable t) {
                        q.offer("");
                    }
                }
            });
            try {
                String r = q.poll(timeoutMs, TimeUnit.MILLISECONDS);
                if (r == null) {
                    // 超时不能只是「不等了」：页面还在加载，它的完成回调会落到下一个请求头上，
                    // 变成「抓 B 却拿到 A 的正文」。这里停掉加载并作废这一代请求。
                    ui.post(new Runnable() {
                        @Override
                        public void run() {
                            try {
                                web.stopLoading();
                            } catch (Throwable ignored) {
                            }
                        }
                    });
                    App.append("debug_search.txt", "[浏览] 超时 " + timeoutMs + "ms，已停止加载："
                            + Util.truncate(url, 140));
                }
                return r == null ? "" : r;
            } catch (Throwable t) {
                return "";
            } finally {
                if (reqGen == my) pendingQ = null;
                notifyBusy(false, url);
            }
        }
    }

    /** AI 正在用浏览器抓取时通知界面（用于静默模式：隐藏页面但保留内核）。 */
    public interface BusyListener {
        void onBusy(boolean busy, String url);
    }

    private volatile BusyListener busyListener;

    public void setBusyListener(BusyListener l) {
        busyListener = l;
    }

    private void notifyBusy(final boolean busy, final String url) {
        final BusyListener l = busyListener;
        if (l == null) return;
        ui.post(new Runnable() {
            @Override
            public void run() {
                l.onBusy(busy, url);
            }
        });
    }

    private void extract(final BlockingQueue<String> q, String mode) {
        final String js = "search".equals(mode) ? JS_SEARCH : textJs();
        ui.post(new Runnable() {
            @Override
            public void run() {
                try {
                    web.evaluateJavascript(js, new android.webkit.ValueCallback<String>() {
                        @Override
                        public void onReceiveValue(String value) {
                            q.offer(decodeJsString(value));
                        }
                    });
                } catch (Throwable t) {
                    q.offer("");
                }
            }
        });
    }

    /** evaluateJavascript 回传的是被 JSON 编码一次的字符串。 */
    private static String decodeJsString(String value) {
        if (value == null) return "";
        String v = value.trim();
        if (v.equals("null")) return "";
        if (v.startsWith("\"")) {
            try {
                return new JSONArray("[" + v + "]").getString(0);
            } catch (Throwable ignored) {
            }
        }
        return v;
    }

    private static List<String[]> parseJsonItems(String json) {
        List<String[]> out = new ArrayList<>();
        if (json == null) return out;
        String s = json.trim();
        if (!s.startsWith("[")) return out;
        try {
            JSONArray arr = new JSONArray(s);
            for (int i = 0; i < arr.length(); i++) {
                JSONObject o = arr.optJSONObject(i);
                if (o == null) continue;
                String t = o.optString("t", "");
                String u = o.optString("u", "");
                String sn = o.optString("s", "");
                if (t.length() == 0 || u.length() == 0) continue;
                out.add(new String[]{t, u, sn});
            }
        } catch (Throwable ignored) {
        }
        return out;
    }

    /** 解析必应 RSS（<item><title><link><description>），一次能拿到 10 条。 */
    static List<String[]> parseRssItems(String xml) {
        List<String[]> out = new ArrayList<>();
        if (xml == null || xml.length() == 0) return out;
        try {
            String[] blocks = xml.split("<item>");
            for (int i = 1; i < blocks.length && out.size() < 12; i++) {
                String b = blocks[i];
                String link = pickTag(b, "link");
                String title = pickTag(b, "title");
                String desc = pickTag(b, "description");
                if (link.length() == 0) continue;
                link = Util.unescape(link.trim());
                title = Util.htmlToText(Util.unescape(title)).replace("\n", " ").trim();
                desc = Util.htmlToText(Util.unescape(desc)).replace("\n", " ").trim();
                if (title.length() == 0) title = link;
                out.add(new String[]{title, link, desc});
            }
        } catch (Throwable ignored) {
        }
        return out;
    }

    private static String pickTag(String block, String tag) {
        int a = block.indexOf("<" + tag + ">");
        if (a < 0) return "";
        int s = a + tag.length() + 2;
        int e = block.indexOf("</" + tag + ">", s);
        if (e < 0) return "";
        return block.substring(s, e).trim();
    }

    private static List<String[]> parseHtmlResults(String html) {
        List<String[]> out = new ArrayList<>();
        if (html == null || html.length() == 0) return out;
        List<String[]> r = null;
        // 360 移动搜索：<div class="g-card res-list"> → <a href="https://m.so.com/jump?u=…"> → <h3>标题</h3>
        // 链接在标题之前、且是跳转链，所以先单独抓这一套，再走通用规则。
        if (html.contains("m.so.com/jump") || html.contains("so.com/jump")) {
            r = parseWith(html,
                    "<div[^>]*class=\"[^\"]*res-list[^\"]*\"[\\s\\S]{0,2000}?<a[^>]*href=\"(https?://[^\"]*so\\.com/jump[^\"]+)\"[\\s\\S]{0,400}?<h3[^>]*>([\\s\\S]{0,400}?)</h3>");
            if (!r.isEmpty()) return r;
        }
        r = parseWith(html,
                "<li[^>]*class=\"[^\"]*b_algo[^\"]*\"[\\s\\S]{0,1200}?<h2[^>]*>[\\s\\S]{0,200}?<a[^>]*href=\"(http[^\"]+)\"[^>]*>([\\s\\S]{0,300}?)</a>");
        if (!r.isEmpty()) return r;
        // DDG lite：链接是协议相对的 //duckduckgo.com/l/?uddg=…，而且 class='result-link' 在 href 之后，
        // 所以既不能用 http 前缀，也不能要求 class 一定在前。这一条是实测（真机取到 23KB 页面但 0 条）后补的。
        r = parseWith(html,
                "<a[^>]*href=\"([^\"]*uddg=[^\"]+)\"[^>]*class=['\"][^'\"]*result-link[^>]*>([\\s\\S]{0,300}?)</a>");
        if (!r.isEmpty()) return r;
        r = parseWith(html,
                "<div[^>]*class=\"[^\"]*(result|c-container)[^\"]*\"[\\s\\S]{0,900}?<h3[^>]*>[\\s\\S]{0,200}?<a[^>]*href=\"(http[^\"]+)\"[^>]*>([\\s\\S]{0,300}?)</a>");
        if (!r.isEmpty()) return r;
        r = parseWith(html, "<a[^>]*class=\"[^\"]*result-link[^\"]*\"[^>]*href=\"(http[^\"]+)\"[^>]*>([\\s\\S]{0,300}?)</a>");
        return r;
    }

    private static List<String[]> parseWith(String html, String regex) {
        List<String[]> out = new ArrayList<>();
        try {
            Matcher m = Pattern.compile(regex, Pattern.CASE_INSENSITIVE).matcher(html);
            while (m.find() && out.size() < 10) {
                String url = fixResultUrl(Util.unescape(m.group(1)));
                String title = Util.htmlToText(m.group(2)).replace("\n", " ").trim();
                if (title.length() == 0) continue;
                out.add(new String[]{title, url, ""});
            }
        } catch (Throwable ignored) {
        }
        return out;
    }

    /** 给自检用：把一段搜索页 HTML 解析成 {标题, 链接, 摘要}，和线上走同一套解析。 */
    public static List<String[]> parseSearchHtml(String html) {
        return fixAll(parseHtmlResults(html));
    }

    private static List<String[]> fixAll(List<String[]> in) {
        List<String[]> out = new ArrayList<>();
        for (String[] it : in) {
            out.add(new String[]{it[0], fixResultUrl(it[1]), it[2]});
        }
        return out;
    }

    /**
     * 搜索结果里的链接清洗：DDG 会把真实地址包在 /l/?uddg=... 里，直接当 URL 用会抓到一个跳转页；
     * 相对链接（以 / 开头）也要补成绝对地址。其余引擎原样返回。
     */
    static String fixResultUrl(String url) {
        if (url == null) return "";
        String s = url.trim();
        if (s.length() == 0) return s;
        // 360 的跳转链：m.so.com/jump?u=<urlencoded 真实地址>&m=…
        if (s.contains("so.com/jump") || s.contains("so.com/link")) {
            for (String k : new String[]{"u=", "url="}) {
                int i = s.indexOf(k);
                if (i < 0) continue;
                i += k.length();
                int amp = s.indexOf('&', i);
                String raw = amp >= 0 ? s.substring(i, amp) : s.substring(i);
                try {
                    String dec = java.net.URLDecoder.decode(raw, "UTF-8");
                    if (dec.startsWith("http")) return dec;
                } catch (Throwable ignored) {
                }
            }
        }
        if (s.contains("uddg=")) {
            int i = s.indexOf("uddg=") + 5;
            int amp = s.indexOf('&', i);
            String raw = amp >= 0 ? s.substring(i, amp) : s.substring(i);
            try {
                String dec = java.net.URLDecoder.decode(raw, "UTF-8");
                if (dec.startsWith("http")) return dec;
            } catch (Throwable ignored) {
            }
        }
        if (s.startsWith("//")) return "https:" + s;
        if (s.startsWith("/")) {
            // 只有从 DuckDuckGo 结果页解析出来的相对链接才补 DDG 域名。
            // 以前不分来源一律补，百度/搜狗结果里的 /link?url=... 会被拼成 duckduckgo 的地址，
            // 抓回来的是错误页面（甚至是 DDG 的搜索页），证据直接跑偏。
            // 现在返回空串，由调用方按「无效链接」丢弃——宁可少一条，也不要一条错的。
            return "";
        }
        return s;
    }

    public static Map<String, String> htmlHeaders() {
        Map<String, String> h = new HashMap<>();
        h.put("Referer", "https://cn.bing.com/");
        return h;
    }
}