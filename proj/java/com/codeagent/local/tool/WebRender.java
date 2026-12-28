package com.codeagent.local.tool;

import com.codeagent.local.*;

import android.graphics.Bitmap;
import android.graphics.Canvas;
import android.view.ViewGroup;
import android.webkit.ValueCallback;
import android.webkit.WebSettings;
import android.webkit.WebView;
import android.webkit.WebViewClient;
import android.widget.FrameLayout;

import java.io.File;
import java.io.FileOutputStream;
import java.util.concurrent.CountDownLatch;
import java.util.concurrent.TimeUnit;

/**
 * 让 AI 用真浏览器跑一遍页面：执行脚本、等渲染完，再取正文、截首屏。
 *
 * 和抓网页的区别：抓网页拿到的是服务器原始返回，靠脚本渲染的站点只能拿到空壳；
 * 这里是真浏览器把脚本跑完之后的画面与文字，才是用户实际看到的内容。
 *
 * 必须挂在界面上才能可靠渲染，所以临时塞一个 1 像素的容器进窗口，用完即拆。
 */
public class WebRender {

    public static class Result {
        public String text;
        public File png;
        public String error;
        public int chars;
        /** 页面动作（点击/输入/滚动/执行脚本）的真实返回，供上层如实报告。 */
        public String actNote;
        /** 这一次要的是「带编号的网页清单」而不是正文。 */
        public boolean snap;
    }

    public static Result run(final MainActivity act, final String url, final boolean wantShot,
                             final int timeoutMs) {
        return exec(act, url, false, wantShot, timeoutMs, null);
    }

    /** 带页面动作：点链接、填输入框、滚动、跑自定义脚本，然后再取正文。 */
    public static Result run(final MainActivity act, final String url, final boolean wantShot,
                             final int timeoutMs, final String action) {
        return exec(act, url, false, wantShot, timeoutMs, action);
    }

    /** 本地网页预览：放开 file:// 读取，真的把脚本跑一遍，再回真实结果。 */
    public static Result runFile(final MainActivity act, final File f, final boolean wantShot,
                                 final int timeoutMs) {
        return runFile(act, f, wantShot, timeoutMs, null);
    }

    /** 本地网页预览 + 页面动作（点编号、填编号、取编号清单），给自检用。 */
    public static Result runFile(final MainActivity act, final File f, final boolean wantShot,
                                 final int timeoutMs, final String action) {
        if (f == null || !f.isFile()) {
            Result r = new Result();
            r.error = "文件不存在：" + (f == null ? "" : f.getAbsolutePath());
            return r;
        }
        return exec(act, "file://" + f.getAbsolutePath(), true, wantShot, timeoutMs, action);
    }

    /**
     * 把「动作指令」翻成一段 JS。支持：
     * click:按文字  / click#选择器  / type#选择器=>要填的字  / scroll:屏数  / js:原始脚本
     * 这是「AI 自己指挥浏览器翻页、点链接」的最小可用入口，不再是只能打开看一眼。
     */
    static String actionScript(String action) {
        if (action == null || action.trim().length() == 0) return null;
        String a = action.trim();
        try {
            if (a.startsWith("js:")) return a.substring(3);
            if (a.startsWith("scroll:")) {
                int n = Integer.parseInt(a.substring(7).trim());
                return "(function(){window.scrollBy(0," + (n * 800) + ");return 'scrolled " + n + "';})()";
            }
            if (a.startsWith("type#") || a.startsWith("type:")) {
                String rest = a.substring(5);
                int idx = rest.indexOf("=>");
                if (idx < 0) return null;
                String sel = jsStr(rest.substring(0, idx).trim());
                String val = jsStr(rest.substring(idx + 2));
                return "(function(){var e=document.querySelector(" + sel + ");"
                        + "if(!e)return 'selector not found';e.focus();e.value=" + val + ";"
                        + "e.dispatchEvent(new Event('input',{bubbles:true}));"
                        + "e.dispatchEvent(new Event('change',{bubbles:true}));return 'typed';})()";
            }
            if (a.startsWith("click#")) {
                String sel = jsStr(a.substring(6).trim());
                return "(function(){var e=document.querySelector(" + sel + ");"
                        + "if(!e)return 'selector not found';e.scrollIntoView({block:'center'});e.click();"
                        + "return 'clicked';})()";
            }
            if (a.startsWith("click:")) {
                String t = jsStr(a.substring(6).trim());
                return "(function(){var t=" + t + ";var els=document.querySelectorAll("
                        + "'a,button,[role=button],input[type=submit],input[type=button],summary,li,span,div');"
                        + "for(var i=0;i<els.length;i++){var e=els[i];var tx=(e.innerText||e.value||'').trim();"
                        + "if(tx===t||(tx.length>0&&tx.length<=40&&tx.indexOf(t)>=0)){"
                        + "e.scrollIntoView({block:'center'});e.click();return 'clicked:'+tx.slice(0,40);}}"
                        + "return 'text not found: '+t;})()";
            }
            // 编号动作：snap 打出来的第几个就点第几个，不再猜选择器
            if (a.startsWith("click@")) {
                String s = a.substring(6).trim();
                if (!s.matches("\\d+")) return null;
                return "(function(){var e=document.querySelector('[data-ca-ref=\"" + s + "\"]');"
                        + "if(!e)return '没有第 " + s + " 号（编号每次打开页面会重排，先 snap 一次再点）';"
                        + "e.scrollIntoView({block:'center'});e.click();return 'clicked@" + s + "';})()";
            }
            if (a.startsWith("type@")) {
                String rest = a.substring(5);
                int idx = rest.indexOf("=>");
                if (idx < 0) return null;
                String num = rest.substring(0, idx).trim();
                if (!num.matches("\\d+")) return null;
                String val = jsStr(rest.substring(idx + 2));
                return "(function(){var e=document.querySelector('[data-ca-ref=\"" + num + "\"]');"
                        + "if(!e)return '没有第 " + num + " 号（编号每次打开页面会重排，先 snap 一次再填）';"
                        + "e.focus();e.value=" + val + ";"
                        + "e.dispatchEvent(new Event('input',{bubbles:true}));"
                        + "e.dispatchEvent(new Event('change',{bubbles:true}));return 'typed@" + num + "';})()";
            }
        } catch (Throwable ignored) {
        }
        return null;
    }

    /**
     * 给页面做一份「带编号的清单」：每个能点/能填的东西挂一个编号（写进 data-ca-ref），
     * 再把编号、角色、可见文字拼成一段短文本交给模型。
     *
     * 好处和 ego-lite 的那套一样：模型看一份就够，点的时候直接说第几号，
     * 不用先猜 CSS 选择器、也不用把整页 HTML 塞进上下文。
     * 拿不到编号的元素一律不列，宁缺毋滥——列了却点不动，比不列更糟。
     */
    static String snapshotScript() {
        return "(function(){try{"
                + "var sel='a[href],button,input:not([type=hidden]),select,textarea,summary,"
                + "[role=button],[role=link],[role=tab],[role=menuitem],[role=checkbox],"
                + "[role=radio],[role=textbox],[role=searchbox],[contenteditable=true],[onclick]';"
                + "var old=document.querySelectorAll('[data-ca-ref]');"
                + "for(var k=0;k<old.length;k++)old[k].removeAttribute('data-ca-ref');"
                + "function nm(e){var t=e.getAttribute('aria-label')||e.getAttribute('placeholder')"
                + "||e.getAttribute('title')||e.getAttribute('alt')||'';"
                + "if(!t){var v=(e.innerText||e.textContent||'');t=v.replace(/\\s+/g,' ').trim();}"
                + "if(!t&&e.value)t=String(e.value);"
                + "if(t.length>50)t=t.slice(0,50)+'…';return t;}"
                + "function role(e){var tg=e.tagName.toLowerCase(),r=e.getAttribute('role');"
                + "if(r)return r;"
                + "if(tg==='a')return '链接';if(tg==='button')return '按钮';if(tg==='select')return '下拉';"
                + "if(tg==='textarea')return '多行框';if(tg==='summary')return '折叠条';"
                + "if(tg==='input'){var ty=(e.type||'text').toLowerCase();"
                + "if(ty==='checkbox')return '勾选';if(ty==='radio')return '单选';"
                + "if(ty==='submit'||ty==='button')return '按钮';if(ty==='search')return '搜索框';"
                + "return '输入框';}return tg;}"
                + "var els=document.querySelectorAll(sel),n=0,out=[];"
                + "for(var i=0;i<els.length&&n<150;i++){var e=els[i];"
                + "var rc=e.getBoundingClientRect();"
                + "if(rc.width<2||rc.height<2)continue;"
                + "var st=window.getComputedStyle(e);"
                + "if(st.visibility==='hidden'||st.display==='none'||st.opacity==='0')continue;"
                + "var t=nm(e);if(!t)continue;"
                + "if(e.disabled)t=t+'（禁用）';"
                + "n++;e.setAttribute('data-ca-ref',String(n));"
                + "var line=n+'. '+role(e)+'：'+t;"
                + "if(e.tagName==='INPUT'||e.tagName==='TEXTAREA'){"
                + "if(e.value&&String(e.value)!==t)line+='（现值：'+String(e.value).slice(0,40)+'）';}"
                + "out.push(line);}"
                + "var head='【页面】'+(document.title||'(无标题)')+'\\n【网址】'+location.href"
                + "+'\\n【能点能填】共 '+n+' 个'+(n>=150?'（只列前 150 个）':'')+'\\n';"
                + "return head+out.join('\\n')+'\\n【怎么用】点第几个写 click@编号，填第几个写 type@编号=>文字';"
                + "}catch(e){return '取编号清单失败：'+e;}})()";
    }

    private static String jsStr(String s) {
        if (s == null) return "''";
        StringBuilder sb = new StringBuilder("'");
        for (int i = 0; i < s.length(); i++) {
            char c = s.charAt(i);
            if (c == '\'' || c == '\\') sb.append('\\').append(c);
            else if (c == '\n') sb.append("\\n");
            else if (c == '\r') sb.append("\\r");
            else sb.append(c);
        }
        return sb.append("'").toString();
    }

    private static Result exec(final MainActivity act, final String url, final boolean fileOk,
                               final boolean wantShot, final int timeoutMs, final String action) {
        return exec(act, url, null, fileOk, wantShot, timeoutMs, action);
    }

    /**
     * 直接渲染一段 HTML，但给它一个真实的网址身份（base 网址）。
     * 用处：自检要验「浏览器统一 Cookie 库里已有的票，AI 打开页面时看不看得到」，
     * 那就必须有个 http 身份；file:// 和 data: 都没有 cookie 可言。
     */
    public static Result runHtml(android.app.Activity act, String baseUrl, String html,
                                 int timeoutMs, String action) {
        if (!(act instanceof MainActivity)) {
            Result r = new Result();
            r.error = "界面还没起来，没法开浏览器渲染。请先回到主页再试。";
            return r;
        }
        return exec((MainActivity) act, baseUrl, html, true, false, timeoutMs, action);
    }

    private static Result exec(final MainActivity act, final String url, final String html,
                               final boolean fileOk, final boolean wantShot, final int timeoutMs,
                               final String action) {
        final Result r = new Result();
        if (act == null) {
            r.error = "界面还没起来，没法开浏览器渲染。请先回到主页再试。";
            return r;
        }
        // 网页渲染也是真的发请求，进门前先过 Guard；file:// 预览走 runFile，不在这里拦。
        // 自带 HTML 的情况（html 不为空）不联网，只是一个带身份的空页面，不过闸门。
        if (!fileOk && html == null) {
            String blocked = Guard.reason(url);
            if (blocked != null) {
                r.error = "这个地址不能打开：" + blocked + "（只允许 http/https 公网页面）";
                return r;
            }
        }

        final CountDownLatch done = new CountDownLatch(1);
        final CountDownLatch js = new CountDownLatch(1);
        final WebView[] holder = new WebView[1];
        final FrameLayout[] hostHolder = new FrameLayout[1];

        act.runOnUiThread(new Runnable() {
            public void run() {
                try {
                    FrameLayout host = new FrameLayout(act);
                    act.addContentView(host, new ViewGroup.LayoutParams(1, 1));
                    hostHolder[0] = host;
                    WebView wv = new WebView(act);
                    WebSettings s = wv.getSettings();
                    s.setJavaScriptEnabled(true);
                    s.setDomStorageEnabled(true);
                    s.setLoadsImagesAutomatically(true);
                    s.setUserAgentString(Util.UA);
                    if (fileOk) {
                        // 本地预览要看自己的工作区文件，只在这个临时 WebView 上放开
                        s.setAllowFileAccess(true);
                        s.setAllowFileAccessFromFileURLs(true);
                        s.setAllowUniversalAccessFromFileURLs(true);
                    }
                    wv.setWebViewClient(new WebViewClient() {
                        @Override
                        public void onPageFinished(WebView v, String u) {
                            done.countDown();
                        }

                        // 跳转目标也要过闸门：公网页面 302 到 127.0.0.1 不能放过去
                        @Override
                        public boolean shouldOverrideUrlLoading(WebView v, String u) {
                            if (!fileOk && Guard.reason(u) != null) return true;
                            return false;
                        }
                    });
                    host.addView(wv, new FrameLayout.LayoutParams(1080, 1800));
                    holder[0] = wv;
                    if (html != null) wv.loadDataWithBaseURL(url, html, "text/html", "utf-8", null);
                    else wv.loadUrl(url);
                } catch (Throwable t) {
                    r.error = "开浏览器失败：" + t;
                    done.countDown();
                    js.countDown();
                }
            }
        });

        try {
            if (!done.await(Math.max(5000, timeoutMs), TimeUnit.MILLISECONDS)) {
                r.error = "页面 " + (timeoutMs / 1000) + " 秒还没加载完（可能是网络慢或页面卡住了）。";
                cleanup(act, holder, hostHolder);
                return r;
            }
            final WebView wv = holder[0];
            if (wv == null) {
                cleanup(act, holder, hostHolder);
                return r;
            }

            act.runOnUiThread(new Runnable() {
                public void run() {
                    wv.evaluateJavascript(
                            "(function(){try{var b=document.body;if(!b)return '';"
                                    + "var t=b.innerText||b.textContent||'';"
                                    + "return t.replace(/\\u00a0/g,' ');}catch(e){return '';}})()",
                            new ValueCallback<String>() {
                                public void onReceiveValue(String s) {
                                    r.text = unquote(s);
                                    js.countDown();
                                }
                            });
                }
            });
            js.await(20, TimeUnit.SECONDS);
            if (r.text == null) r.text = "";

            // 页面动作：可以连着写多个，用 | 隔开，按顺序一个个做。
            //   snap            → 生成带编号的清单（每个能点能填的都挂号）
            //   click@编号      → 点第几号
            //   type@编号=>文字 → 往第几号里填字
            //   click:文字 / click#选择器 / scroll:屏数 / js:脚本 → 原来那套照旧
            if (action != null && action.trim().length() > 0) {
                StringBuilder note = new StringBuilder();
                String[] acts = action.split("\\|");
                for (int ai = 0; ai < acts.length; ai++) {
                    String one = acts[ai].trim();
                    if (one.length() == 0) continue;
                    boolean isSnap = "snap".equalsIgnoreCase(one) || "snapshot".equalsIgnoreCase(one);
                    String actJs = isSnap ? snapshotScript() : actionScript(one);
                    if (actJs == null) {
                        if (note.length() > 0) note.append("；");
                        note.append("看不懂的动作：").append(one);
                        continue;
                    }
                    final String jsFinal = actJs;
                    final CountDownLatch acted = new CountDownLatch(1);
                    final String[] got = new String[1];
                    act.runOnUiThread(new Runnable() {
                        public void run() {
                            try {
                                wv.evaluateJavascript("(function(){try{return " + jsFinal
                                                + ";}catch(e){return '动作出错：'+e;}})()",
                                        new ValueCallback<String>() {
                                            public void onReceiveValue(String s) {
                                                got[0] = unquote(s);
                                                acted.countDown();
                                            }
                                        });
                            } catch (Throwable t) {
                                got[0] = "动作执行失败：" + t;
                                acted.countDown();
                            }
                        }
                    });
                    acted.await(20, TimeUnit.SECONDS);
                    String res = got[0] == null ? "" : got[0];
                    // 动作常常触发跳转/异步加载，给它一点时间反应
                    if (!isSnap) Thread.sleep(1200);
                    if (isSnap && res.length() > 0) {
                        r.snap = true;
                        r.text = res;
                    } else if (!isSnap && res.length() > 0) {
                        if (note.length() > 0) note.append("；");
                        note.append(res);
                    } else if (!isSnap) {
                        // 动作跑完了但什么都没返回（例如取到的值是空字符串）：如实写出来，别装作有结果
                        if (note.length() > 0) note.append("；");
                        note.append("（").append(one).append(" 执行了，但返回空）");
                    }
                }
                r.actNote = note.toString();
                // 做过动作：重新取一次正文（截图前的正文才是动作之后的样子）
                final CountDownLatch again = new CountDownLatch(1);
                act.runOnUiThread(new Runnable() {
                    public void run() {
                        wv.evaluateJavascript(
                                "(function(){try{var b=document.body;if(!b)return '';"
                                        + "var t=b.innerText||b.textContent||'';"
                                        + "return t.replace(/\\u00a0/g,' ');}catch(e){return '';}})()",
                                new ValueCallback<String>() {
                                    public void onReceiveValue(String s) {
                                        String t2 = unquote(s);
                                        if (!r.snap && t2 != null && t2.length() > 0) r.text = t2;
                                        again.countDown();
                                    }
                                });
                    }
                });
                again.await(10, TimeUnit.SECONDS);
            }

            if (wantShot) {
                r.png = shot(act, wv);
            }
        } catch (Throwable t) {
            r.error = "渲染过程出错：" + t;
        } finally {
            cleanup(act, holder, hostHolder);
        }

        r.chars = r.text == null ? 0 : r.text.length();
        if (r.error == null && r.chars == 0 && r.png == null) {
            r.error = "页面打开了，但正文是空的，截图也没拿到。可能是纯图片页面，或站点挡住了脚本。";
        }
        return r;
    }

    private static File shot(MainActivity act, final WebView wv) {
        try {
            if (wv.getWidth() <= 0 || wv.getHeight() <= 0) return null;
            final Bitmap bmp = Bitmap.createBitmap(wv.getWidth(), wv.getHeight(), Bitmap.Config.ARGB_8888);
            final CountDownLatch drew = new CountDownLatch(1);
            act.runOnUiThread(new Runnable() {
                public void run() {
                    try {
                        Canvas cv = new Canvas(bmp);
                        wv.draw(cv);
                    } catch (Throwable ignored) {
                    } finally {
                        drew.countDown();
                    }
                }
            });
            drew.await(10, TimeUnit.SECONDS);
            // 秒级时间戳同一秒内会撞名，第二张把第一张覆盖掉：这里撞了就加序号。
            String stamp = new java.text.SimpleDateFormat("MMdd_HHmmss", java.util.Locale.US)
                    .format(new java.util.Date());
            File out = new File(act.getFilesDir(), "workspace/网页截图_" + stamp + ".png");
            for (int i = 1; i < 1000 && out.exists(); i++) {
                out = new File(act.getFilesDir(), "workspace/网页截图_" + stamp + "_" + i + ".png");
            }
            File p = out.getParentFile();
            if (p != null && !p.exists()) p.mkdirs();
            FileOutputStream os = new FileOutputStream(out);
            try {
                bmp.compress(Bitmap.CompressFormat.PNG, 92, os);
            } finally {
                os.close();
            }
            bmp.recycle();
            return out;
        } catch (Throwable t) {
            return null;
        }
    }

    private static void cleanup(final MainActivity act, final WebView[] wv, final FrameLayout[] host) {
        act.runOnUiThread(new Runnable() {
            public void run() {
                try {
                    if (host[0] != null && host[0].getParent() instanceof ViewGroup) {
                        ((ViewGroup) host[0].getParent()).removeView(host[0]);
                    }
                } catch (Throwable ignored) {
                }
                try {
                    if (wv[0] != null) {
                        wv[0].stopLoading();
                        wv[0].removeAllViews();
                        wv[0].destroy();
                    }
                } catch (Throwable ignored) {
                }
            }
        });
    }

    /** Javascript 回传的是 JSON 字符串字面量，这里还原成原文。 */
    private static String unquote(String s) {
        if (s == null) return "";
        if ("null".equals(s)) return "";
        if (s.length() >= 2 && s.charAt(0) == '"' && s.charAt(s.length() - 1) == '"') {
            StringBuilder sb = new StringBuilder();
            for (int i = 1; i < s.length() - 1; i++) {
                char ch = s.charAt(i);
                if (ch == '\\' && i + 1 < s.length() - 1) {
                    char nx = s.charAt(++i);
                    switch (nx) {
                        case 'n': sb.append('\n'); break;
                        case 'r': sb.append('\r'); break;
                        case 't': sb.append('\t'); break;
                        case '"': sb.append('"'); break;
                        case '\\': sb.append('\\'); break;
                        case 'u':
                            if (i + 4 < s.length()) {
                                try {
                                    sb.append((char) Integer.parseInt(s.substring(i + 1, i + 5), 16));
                                    i += 4;
                                } catch (Throwable ignored) {
                                }
                            }
                            break;
                        default: sb.append(nx);
                    }
                } else {
                    sb.append(ch);
                }
            }
            return sb.toString();
        }
        return s;
    }
}
