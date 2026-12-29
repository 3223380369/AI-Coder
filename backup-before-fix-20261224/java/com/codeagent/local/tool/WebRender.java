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
    }

    public static Result run(final MainActivity act, final String url, final boolean wantShot,
                             final int timeoutMs) {
        final Result r = new Result();
        if (act == null) {
            r.error = "界面还没起来，没法开浏览器渲染。请先回到主页再试。";
            return r;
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
                    wv.setWebViewClient(new WebViewClient() {
                        @Override
                        public void onPageFinished(WebView v, String u) {
                            done.countDown();
                        }
                    });
                    host.addView(wv, new FrameLayout.LayoutParams(1080, 1800));
                    holder[0] = wv;
                    wv.loadUrl(url);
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
            File out = new File(act.getFilesDir(), "workspace/网页截图_"
                    + new java.text.SimpleDateFormat("MMdd_HHmmss", java.util.Locale.US).format(new java.util.Date())
                    + ".png");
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
