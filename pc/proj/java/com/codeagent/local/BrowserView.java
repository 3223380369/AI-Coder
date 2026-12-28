package com.codeagent.local;

import android.content.Context;
import android.graphics.Typeface;
import android.text.InputType;
import android.view.Gravity;
import android.view.View;
import android.view.inputmethod.EditorInfo;
import android.webkit.WebView;
import android.widget.EditText;
import android.widget.FrameLayout;
import android.widget.LinearLayout;
import android.widget.TextView;
import android.widget.Toast;

/** 浏览器页：内置 WebView，人和 AI 共用同一个浏览器内核。 */
public class BrowserView extends LinearLayout {

    public interface Host {
        void askAgentWithContext(String prompt);

        void showStatus(String s);
    }

    private final Context ctx;
    private final Host host;
    private final BrowserController controller;
    private final EditText urlBar;
    private final TextView titleView;
    private WebView web;
    private TextView silentMask;

    /**
     * 只有停在「浏览器」标签时，这一页才允许抢焦点。
     * 之前浏览器页是垫在最底层的常驻 View，地址栏一直可聚焦：切到对话/设置后，
     * 输入法焦点可能还留在隐藏的地址栏里（真机上表现为打字打进了网址栏，对话输入框收不到）。
     */
    public void setActive(boolean active) {
        setFocusable(active);
        setFocusableInTouchMode(active);
        urlBar.setFocusable(active);
        urlBar.setFocusableInTouchMode(active);
        if (web != null) web.setFocusable(active);
        if (!active) {
            urlBar.clearFocus();
            clearFocus();
        }
    }

    public BrowserView(Context c, Host host) {
        super(c);
        this.ctx = c;
        this.host = host;
        setOrientation(VERTICAL);
        setBackgroundColor(getResources().getColor(R.color.bg));

        WebView web = new WebView(c);
        this.web = web;
        controller = new BrowserController(web);

        int p = Util.dp(ctx, 8);

        LinearLayout urlRow = new LinearLayout(ctx);
        urlRow.setOrientation(HORIZONTAL);
        urlRow.setGravity(Gravity.CENTER_VERTICAL);
        urlRow.setPadding(p, p, p, Util.dp(ctx, 2));
        urlRow.setBackgroundColor(getResources().getColor(R.color.bgTop));

        urlBar = new EditText(ctx);
        urlBar.setSingleLine(true);
        urlBar.setTextSize(13f);
        urlBar.setTextColor(getResources().getColor(R.color.text));
        urlBar.setHintTextColor(getResources().getColor(R.color.sub));
        urlBar.setHint("输入网址或搜索词");
        urlBar.setInputType(InputType.TYPE_CLASS_TEXT | InputType.TYPE_TEXT_VARIATION_URI);
        urlBar.setImeOptions(EditorInfo.IME_ACTION_GO);
        urlBar.setBackgroundColor(getResources().getColor(R.color.card));
        urlBar.setPadding(Util.dp(ctx, 10), Util.dp(ctx, 6), Util.dp(ctx, 10), Util.dp(ctx, 6));
        urlBar.setOnEditorActionListener(new TextView.OnEditorActionListener() {
            @Override
            public boolean onEditorAction(TextView v, int actionId, android.view.KeyEvent event) {
                go();
                return true;
            }
        });
        urlRow.addView(urlBar, new LinearLayout.LayoutParams(0,
                LinearLayout.LayoutParams.WRAP_CONTENT, 1f));
        urlRow.addView(smallBtn("打开", new OnClickListener() {
            @Override
            public void onClick(View v) {
                go();
            }
        }));
        addView(urlRow, new LinearLayout.LayoutParams(
                LinearLayout.LayoutParams.MATCH_PARENT, LinearLayout.LayoutParams.WRAP_CONTENT));

        LinearLayout nav = new LinearLayout(ctx);
        nav.setOrientation(HORIZONTAL);
        nav.setGravity(Gravity.CENTER_VERTICAL);
        nav.setPadding(p, 0, p, Util.dp(ctx, 4));
        nav.setBackgroundColor(getResources().getColor(R.color.bgTop));
        nav.addView(smallBtn("←", new OnClickListener() {
            @Override
            public void onClick(View v) {
                controller.goBack();
            }
        }));
        nav.addView(smallBtn("→", new OnClickListener() {
            @Override
            public void onClick(View v) {
                controller.goForward();
            }
        }));
        nav.addView(smallBtn("刷新", new OnClickListener() {
            @Override
            public void onClick(View v) {
                controller.reload();
            }
        }));

        titleView = new TextView(ctx);
        titleView.setTextSize(11f);
        titleView.setTextColor(getResources().getColor(R.color.sub));
        titleView.setSingleLine(true);
        titleView.setEllipsize(android.text.TextUtils.TruncateAt.END);
        nav.addView(titleView, new LinearLayout.LayoutParams(0,
                LinearLayout.LayoutParams.WRAP_CONTENT, 1f));

        nav.addView(smallBtn("交给 AI 读", new OnClickListener() {
            @Override
            public void onClick(View v) {
                handToAI();
            }
        }));
        addView(nav, new LinearLayout.LayoutParams(
                LinearLayout.LayoutParams.MATCH_PARENT, LinearLayout.LayoutParams.WRAP_CONTENT));

        FrameLayout stage = new FrameLayout(ctx);
        stage.addView(web, new FrameLayout.LayoutParams(
                FrameLayout.LayoutParams.MATCH_PARENT, FrameLayout.LayoutParams.MATCH_PARENT));

        silentMask = new TextView(ctx);
        silentMask.setText("🔎 AI 正在读取网页…");
        silentMask.setTextSize(13f);
        silentMask.setTextColor(getResources().getColor(R.color.sub));
        silentMask.setGravity(Gravity.CENTER);
        silentMask.setBackgroundColor(getResources().getColor(R.color.bg));
        silentMask.setVisibility(GONE);
        stage.addView(silentMask, new FrameLayout.LayoutParams(
                FrameLayout.LayoutParams.MATCH_PARENT, FrameLayout.LayoutParams.MATCH_PARENT));

        addView(stage, new LinearLayout.LayoutParams(
                LinearLayout.LayoutParams.MATCH_PARENT, 0, 1f));

        controller.setPageListener(new BrowserController.PageListener() {
            @Override
            public void onPageStartedLoad(String url, String title) {
                urlBar.setText(url);
            }

            @Override
            public void onPageFinished(String url, String title) {
                urlBar.setText(url);
                titleView.setText(title == null ? "" : title);
            }
        });

        controller.loadVisible("https://cn.bing.com");
        // 默认不参与焦点竞争：浏览器藏在对话/代码页后面时，地址栏抢走焦点会让用户打的字
        // 全部跑进 https://cn.bing.com 那一行。切到浏览器标签时 MainActivity 会 setActive(true)。
        setActive(false);
    }

    public BrowserController controller() {
        return controller;
    }

    /** 静默模式：AI 抓页时把 WebView 藏起来（仍挂在窗口上，JS 照常执行），只留一行提示。 */
    public void setSilent(final boolean silent, final String url) {
        if (web == null) return;
        post(new Runnable() {
            @Override
            public void run() {
                if (silent) {
                    // 只盖一层遮罩，WebView 仍保持 VISIBLE 且持续渲染，
                    // 否则部分站点的 JS 定时器会被系统降频，抽取会超时。
                    silentMask.setText("🔎 AI 正在读取：\n" + (url == null ? "" : Util.truncate(url, 70)));
                    silentMask.setVisibility(VISIBLE);
                } else {
                    silentMask.setVisibility(GONE);
                }
            }
        });
    }

    public void loadUrl(String url) {
        if (url == null || url.length() == 0) return;
        if (!url.startsWith("http")) url = "https://" + url;
        controller.loadVisible(url);
    }

    public void focusUrl() {
        urlBar.requestFocus();
    }

    private TextView smallBtn(String label, OnClickListener l) {
        TextView tv = new TextView(ctx);
        tv.setText(label);
        tv.setTextSize(12f);
        tv.setTextColor(getResources().getColor(R.color.accent));
        tv.setTypeface(Typeface.DEFAULT);
        tv.setPadding(Util.dp(ctx, 9), Util.dp(ctx, 8), Util.dp(ctx, 9), Util.dp(ctx, 8));
        tv.setOnClickListener(l);
        return tv;
    }

    private void go() {
        String s = urlBar.getText().toString().trim();
        if (s.length() == 0) return;
        if (!s.startsWith("http://") && !s.startsWith("https://")) {
            if (s.contains(".") && !s.contains(" ")) {
                s = "https://" + s;
            } else {
                s = BrowserController.searchUrl(s, "bing");
            }
        }
        controller.loadVisible(s);
    }

    private void handToAI() {
        final String url = controller.getCurrentUrl();
        if (url == null || url.length() == 0) {
            Toast.makeText(ctx, "先打开一个网页", Toast.LENGTH_SHORT).show();
            return;
        }
        if (host != null) host.showStatus("正在提取网页正文…");
        new Thread(new Runnable() {
            @Override
            public void run() {
                final String text = controller.fetchBlocking(url);
                if (host != null) {
                    host.askAgentWithContext("下面是我正在看的网页正文（" + url + "），请只依据这段原文回答我的问题；"
                            + "原文没写的内容直接说「网页里没有提到」，不要拿记忆或别的网站的内容补；"
                            + "原文确实不够时，再自己发 FETCH 去读别的页面：\n\n" + Util.truncate(text, 6000)
                            + "\n\n我的问题：");
                    host.showStatus("就绪");
                }
            }
        }, "browser-extract").start();
    }
}