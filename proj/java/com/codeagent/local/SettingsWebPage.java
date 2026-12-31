package com.codeagent.local;

import android.content.Context;
import android.os.Handler;
import android.os.Looper;
import android.text.InputType;
import android.view.View;
import android.view.View.OnClickListener;
import android.widget.CheckBox;
import android.widget.EditText;
import android.widget.LinearLayout;
import android.widget.TextView;
import android.widget.Toast;

/**
 * 设置 · 联网研究页。
 * 一键检测、搜索引擎切换、SearXNG 地址与结果条数、广告规则同步、代理探测与实测、
 * 网页净化开关、按机型回填检索策略、智能体步数与写文件开关。
 */
public class SettingsWebPage {

    /** 页面要的宿主能力：同步广告规则、按机型回填其它页的推荐值。 */
    public interface Host {
        void syncAdRules();

        /** 按本机内存算出的推荐值，交给外层一并回填（模型页的上下文/线程等）。 */
        void onTuned(DeviceProfile p);
    }

    private final Context ctx;
    private final UiKit ui;
    private final Prefs prefs;
    private final Host host;
    private final Handler main = new Handler(Looper.getMainLooper());

    private TextView webCheckView;
    private TextView engineView;
    private EditText searxEt;
    private EditText resultsEt;
    private TextView adRuleView;
    private EditText proxyEt;
    private TextView proxyView;
    private CheckBox purifyCb;
    private CheckBox purifyStrictCb;
    private TextView deviceInfo;
    private EditText roundsEt;
    private EditText budgetEt;
    private EditText segsEt;
    private EditText drillEt;
    private EditText timeoutEt;
    private EditText dedupEt;
    private EditText rsCallsEt;
    private EditText rsCacheEt;
    private EditText parEt;
    private EditText fanEt;
    private EditText evSegEt;
    private EditText evTotalEt;
    private EditText rsWaitEt;
    private EditText pageCacheEt;
    private CheckBox mixedCb;
    private CheckBox tpcCb;
    private CheckBox firstPartyCb;
    private TextView loginView;
    private TextView srcPrimaryPill;
    private TextView srcAnyPill;
    private CheckBox autoTuneCb;
    private EditText stepsEt;
    private CheckBox allowWriteCb;

    public SettingsWebPage(Context ctx, UiKit ui, Prefs prefs, Host host) {
        this.ctx = ctx;
        this.ui = ui;
        this.prefs = prefs;
        this.host = host;
    }

    public LinearLayout build() {
        LinearLayout body = ui.newBody();
        body.addView(buildLightpandaCard());
        body.addView(ui.groupLabel("一键检测"));
        webCheckView = ui.hint("点一下会真发请求：设置里摆出来的每个搜索源（现在 6 个）+ 广告规则计数 + 引用校验，结果里 PASS / WARN 一个不藏，谁没结果会直接写出来。");
        body.addView(ui.button("一键检测（搜索 / 规则 / 校验）", new OnClickListener() {
            @Override
            public void onClick(View v) {
                runWebCheck();
            }
        }));
        body.addView(webCheckView);
        body.addView(ui.groupLabel("搜索引擎"));
        engineView = ui.hint("当前引擎：" + SettingsView.engineLabel(prefs.engineName()));
        body.addView(engineView);
        LinearLayout engRow = new LinearLayout(ctx);
        engRow.setOrientation(LinearLayout.HORIZONTAL);
        engRow.addView(ui.button("Bing", new OnClickListener() {
            @Override
            public void onClick(View v) {
                prefs.setStr(Prefs.K_ENGINE, "bing");
                refreshEngine();
            }
        }));
        engRow.addView(ui.button("360 搜索（手机版）", new OnClickListener() {
            @Override
            public void onClick(View v) {
                prefs.setStr(Prefs.K_ENGINE, "so360");
                refreshEngine();
            }
        }));
        engRow.addView(ui.button("DuckDuckGo", new OnClickListener() {
            @Override
            public void onClick(View v) {
                prefs.setStr(Prefs.K_ENGINE, "ddg");
                refreshEngine();
            }
        }));
        body.addView(engRow);
        LinearLayout engRow2 = new LinearLayout(ctx);
        engRow2.setOrientation(LinearLayout.HORIZONTAL);
        engRow2.addView(ui.button("GitHub 仓库", new OnClickListener() {
            @Override
            public void onClick(View v) {
                prefs.setStr(Prefs.K_ENGINE, "github");
                refreshEngine();
            }
        }));
        engRow2.addView(ui.button("SearXNG", new OnClickListener() {
            @Override
            public void onClick(View v) {
                prefs.setStr(Prefs.K_ENGINE, "searx");
                refreshEngine();
            }
        }));
        engRow2.addView(ui.button("Hacker News", new OnClickListener() {
            @Override
            public void onClick(View v) {
                prefs.setStr(Prefs.K_ENGINE, "hn");
                refreshEngine();
            }
        }));
        body.addView(engRow2);
        LinearLayout engRow3 = new LinearLayout(ctx);
        engRow3.setOrientation(LinearLayout.HORIZONTAL);
        engRow3.addView(ui.button("Stack Overflow", new OnClickListener() {
            @Override
            public void onClick(View v) {
                prefs.setStr(Prefs.K_ENGINE, "so");
                refreshEngine();
            }
        }));
        body.addView(engRow3);
        body.addView(ui.hint("上面这几个是程序真会去用的渠道，点一下「一键检测」它会给每个引擎真发一次请求，"
                + "通不通、几条、多少毫秒都列出来。360 走手机版页面、在本机浏览器里真渲染再取结果；"
                + "但实测这台机器上 360 会按来源直接回「访问异常」页（手机版和电脑版都拦，换 UA 也没用，"
                + "返回的页面只有五六个 KB、零条结果），所以它不一定能出数，别当主力引擎用。"
                + "DuckDuckGo 要能连外网才有结果；SearXNG 得先在下面填自己的实例地址，填 127.0.0.1 只在你电脑上跑着实例时才有效。"));
        searxEt = ui.fieldGroup(body, "SearXNG 地址（自建或局域网都行，如 http://127.0.0.1:8080）",
                prefs.str(Prefs.K_SEARX_BASE, "http://127.0.0.1:8080"),
                InputType.TYPE_CLASS_TEXT | InputType.TYPE_TEXT_VARIATION_URI);
        body.addView(ui.hint("SearXNG 走 /search?q=…&format=json，返回 struct 里的 title/url/content；"
                + "引擎选它时不必过 WebView，能直接并发请求。"));
        resultsEt = ui.fieldGroup(body, "每次返回结果条数", String.valueOf(prefs.maxResults()),
                InputType.TYPE_CLASS_NUMBER);
        body.addView(ui.hint("搜索走 App 内置浏览器内核，不需要任何 Key。"));
        body.addView(ui.groupLabel("登录态共用"));
        body.addView(ui.hint("要登录才给看的网站：在本程序「浏览器」里登录一次就行，AI 打开同一个站点用的是同一份登录票，"
                + "不用再登一遍。账号、密码、验证码都由你自己填，AI 不会代填、也不会把登录票导出或外发。"
                + "想确认这件事是真的：设置 →「日志与自检」→「全部跑一遍」，里面「登录态共用」那一段会当场放一张票、"
                + "再让 AI 去读，读得到才算通过。"));
        LinearLayout loginRow = new LinearLayout(ctx);
        loginRow.setOrientation(LinearLayout.HORIZONTAL);
        loginRow.addView(ui.button("看看登录了哪些站", new OnClickListener() {
            @Override
            public void onClick(View v) {
                loginView.setText(WebLogin.status(ctx));
            }
        }));
        loginRow.addView(ui.button("清空登录状态", new OnClickListener() {
            @Override
            public void onClick(View v) {
                loginView.setText(WebLogin.clear(ctx));
            }
        }));
        body.addView(loginRow);
        loginView = ui.hint("还没查。点「看看登录了哪些站」会真的逐个站点去问一次，问到几条就报几条。");
        body.addView(loginView);

        body.addView(ui.groupLabel("广告与垃圾拦截"));
        adRuleView = ui.hint("当前规则：" + AdBlock.ruleStatus());
        body.addView(adRuleView);
        body.addView(ui.button("同步公开规则（EasyList China / uBO / AdGuard）", new OnClickListener() {
            @Override
            public void onClick(View v) {
                if (host != null) host.syncAdRules();
            }
        }));
        body.addView(ui.hint("规则来自公开仓库的订阅文本，只取域名屏蔽与站点修饰子集，"
                + "和内置规则同一套解析；下载失败会保留旧规则，不会把拦截能力清空。"));

        body.addView(ui.groupLabel("代理（科学上网）"));
        proxyEt = ui.fieldGroup(body, "代理地址（留空=直连）", prefs.str(Prefs.K_PROXY, ""),
                InputType.TYPE_CLASS_TEXT | InputType.TYPE_TEXT_VARIATION_URI);
        proxyView = ui.hint(proxyHint());
        body.addView(proxyView);
        LinearLayout proxyRow = new LinearLayout(ctx);
        proxyRow.setOrientation(LinearLayout.HORIZONTAL);
        proxyRow.addView(ui.button("自动探测", new OnClickListener() {
            @Override
            public void onClick(View v) {
                proxyView.setText("正在探测本机代理口…");
                new Thread(new Runnable() {
                    public void run() {
                        final String hp = Util.detectProxy();
                        main.post(new Runnable() {
                            public void run() {
                                if (hp.length() == 0) {
                                    proxyView.setText("没探到本机代理口（Clash/v2ray 未开或端口不是默认 7890）");
                                } else {
                                    proxyEt.setText(hp);
                                    proxyView.setText("探到 " + hp + "，记得点保存后再测试");
                                }
                            }
                        });
                    }
                }, "proxy-detect").start();
            }
        }));
        proxyRow.addView(ui.button("测试代理", new OnClickListener() {
            @Override
            public void onClick(View v) {
                final String hp = proxyEt.getText().toString().trim();
                proxyView.setText("正在通过 " + (hp.length() == 0 ? "直连" : hp) + " 访问 python.org…");
                new Thread(new Runnable() {
                    public void run() {
                        Util.configureProxy(hp);
                        String out;
                        long t0 = System.currentTimeMillis();
                        try {
                            String b = Util.httpGet("https://www.python.org/downloads/", null, 15000, 200000);
                            out = (b == null || b.length() < 100)
                                    ? "失败：拿到了 " + (b == null ? 0 : b.length()) + " 字节，代理没通或页面被拦"
                                    : "成功：拿到 " + b.length() + " 字节，用时 "
                                    + (System.currentTimeMillis() - t0) + "ms";
                        } catch (Throwable t) {
                            out = "失败：" + t.getClass().getSimpleName() + " " + Util.truncate("" + t.getMessage(), 60);
                        }
                        final String o = out;
                        main.post(new Runnable() {
                            public void run() {
                                proxyView.setText(o);
                            }
                        });
                    }
                }, "proxy-test").start();
            }
        }));
        body.addView(proxyRow);

        body.addView(ui.groupLabel("网页净化"));
        purifyCb = ui.check("拦截广告域名 + 清除页面广告位", prefs.purify());
        body.addView(purifyCb);
        purifyStrictCb = ui.check("严格模式（浮层弹窗、推荐流广告、标着「广告/赞助」的搜索结果）",
                prefs.purifyStrict());
        body.addView(purifyStrictCb);
        body.addView(ui.hint("进化规则：同一广告选择器在某站点命中 3 次后会自动写入该站点专属规则，"
                + "下次打开先注入；规则保存在 files/adblock_rules.txt。"));

        body.addView(ui.groupLabel("检索策略（按机型调整）"));
        deviceInfo = ui.hint("");
        body.addView(deviceInfo);
        LinearLayout tuneRow = new LinearLayout(ctx);
        tuneRow.setOrientation(LinearLayout.HORIZONTAL);
        tuneRow.addView(ui.button("按本机内存自动匹配", new OnClickListener() {
            @Override
            public void onClick(View v) {
                DeviceProfile p = new DeviceProfile(ctx);
                prefs.applyAutoTune(p);
                fillTuned(p);
                if (host != null) host.onTuned(p);
                Toast.makeText(ctx, "已按本机 " + p.totalMb + " MB 内存匹配参数", Toast.LENGTH_LONG).show();
            }
        }));
        body.addView(tuneRow);
        roundsEt = ui.fieldGroup(body, "最多检索轮数（≥1，按需填）", String.valueOf(prefs.researchRounds()),
                InputType.TYPE_CLASS_NUMBER);
        budgetEt = ui.fieldGroup(body, "证据包字符预算（≥500，按需填）", String.valueOf(prefs.evidenceBudget()),
                InputType.TYPE_CLASS_NUMBER);
        segsEt = ui.fieldGroup(body, "证据段数上限（≥1，按需填）", String.valueOf(prefs.evidenceSegments()),
                InputType.TYPE_CLASS_NUMBER);
        drillEt = ui.fieldGroup(body, "摘要不足时下钻正文页数（0=不下钻）", String.valueOf(prefs.drillPages()),
                InputType.TYPE_CLASS_NUMBER);
        timeoutEt = ui.fieldGroup(body, "单次搜索超时（毫秒，≥1000）", String.valueOf(prefs.searchTimeout()),
                InputType.TYPE_CLASS_NUMBER);
        dedupEt = ui.fieldGroup(body, "重复提问判定窗口（分钟，0 = 按上下文自动）",
                String.valueOf(prefs.i(Prefs.K_DEDUP_MIN, 0)), InputType.TYPE_CLASS_NUMBER);
        rsCallsEt = ui.fieldGroup(body, "单轮检索次数上限（0 = 按机型自动）",
                String.valueOf(prefs.i(Prefs.K_RS_CALLS, 0)), InputType.TYPE_CLASS_NUMBER);
        rsCacheEt = ui.fieldGroup(body, "同问题材料复用时长（分钟，0 = 按三十分钟）",
                String.valueOf(prefs.i(Prefs.K_RS_CACHE_MIN, 0)), InputType.TYPE_CLASS_NUMBER);
        parEt = ui.fieldGroup(body, "检索并发路数（0 = 按 CPU 自动，填了就是上限）",
                String.valueOf(prefs.i(Prefs.K_RESEARCH_PAR, 0)), InputType.TYPE_CLASS_NUMBER);
        fanEt = ui.fieldGroup(body, "每个查询额外开几趟引擎（0~3：0 只用主引擎，3 含第二页+RSS+DDG）",
                String.valueOf(prefs.i(Prefs.K_RESEARCH_FAN, 3)), InputType.TYPE_CLASS_NUMBER);
        evSegEt = ui.fieldGroup(body, "单段证据字符上限（0 = 不切段）",
                String.valueOf(prefs.i(Prefs.K_EV_SEG, 2000)), InputType.TYPE_CLASS_NUMBER);
        evTotalEt = ui.fieldGroup(body, "一次研究交给模型的证据总量（0 = 不限）",
                String.valueOf(prefs.i(Prefs.K_EV_TOTAL, 24000)), InputType.TYPE_CLASS_NUMBER);
        rsWaitEt = ui.fieldGroup(body, "单条检索等待上限（毫秒，0 = 搜索超时 + 5 秒）",
                String.valueOf(prefs.i(Prefs.K_RS_WAIT, 0)), InputType.TYPE_CLASS_NUMBER);
        pageCacheEt = ui.fieldGroup(body, "网页正文缓存时长（分钟，0 = 不缓存、每轮重抓）",
                String.valueOf(prefs.i(Prefs.K_PAGE_CACHE_MIN, 360)), InputType.TYPE_CLASS_NUMBER);
        body.addView(ui.hint("这几项以前是写死的（2000 字/24000 字/25 秒/6 小时），"
                + "现在全部按这里填的走：填 0 就是不限制或不缓存。"));
        body.addView(ui.hint("上面四项留零都表示「按本机自动」；填了数字就完全按你填的跑，"
                + "不再被自动值覆盖。检索次数填大、复用时长填小，研究会更彻底也更慢。"));
        firstPartyCb = ui.check("优先限定一手站点（site:github.com 等）", prefs.firstPartyFirst());
        body.addView(firstPartyCb);
        body.addView(ui.hint("来源口径：一手优先时，正规来源够两个就不收社区转述站；"
                + "社区那篇讲得最清楚的场景，切到不限来源。点一下立即生效，不用再点保存。"));
        LinearLayout srcRow = new LinearLayout(ctx);
        srcRow.setOrientation(LinearLayout.HORIZONTAL);
        srcPrimaryPill = ui.pill("一手优先", new OnClickListener() {
            @Override
            public void onClick(View v) {
                prefs.setSourceMode("preferPrimary");
                syncSourceMode();
                Toast.makeText(ctx, "已切到一手优先：正规来源够两个就不收社区转述站", Toast.LENGTH_SHORT).show();
            }
        });
        srcAnyPill = ui.pill("不限来源", new OnClickListener() {
            @Override
            public void onClick(View v) {
                prefs.setSourceMode("any");
                syncSourceMode();
                Toast.makeText(ctx, "已切到不限来源：社区文章照样进证据，来源照常标注", Toast.LENGTH_SHORT).show();
            }
        });
        srcRow.addView(srcPrimaryPill);
        srcRow.addView(srcAnyPill);
        body.addView(srcRow);
        syncSourceMode();
        autoTuneCb = ui.check("仅首次启动按内存匹配（之后以手填值为准）", prefs.autoTune());
        body.addView(autoTuneCb);
        body.addView(ui.hint("这些性能参数以你填的为准，保存后启动不会再被自动覆盖。"
                + "填得越大越吃内存、越慢；超过物理内存时，加载失败会直接报内存不足。"));

        body.addView(ui.groupLabel("网页安全边界"));
        mixedCb = ui.check("允许 https 页面里的 http 子资源（默认开：关掉会让一批老站点白屏）",
                prefs.b(Prefs.K_WEB_MIXED_CONTENT, true));
        body.addView(mixedCb);
        tpcCb = ui.check("允许第三方 Cookie（默认开：关掉后很多站点的登录态会失效）",
                prefs.b(Prefs.K_WEB_THIRD_PARTY_COOKIE, true));
        body.addView(tpcCb);
        body.addView(ui.hint("说明清楚代价：这两项开着，内置浏览器更接近普通浏览器，能正常显示老站点、"
                + "也能沿用你在网页里已登录的账号；代价是页面可以用明文子资源、第三方 Cookie 也能读到登录态。"
                + "只用 AI 抓公开资料时，把这两项关掉更安全，但可能要重新登录或遇到白屏。"));

        body.addView(ui.groupLabel("智能体"));
        stepsEt = ui.fieldGroup(body, "最多工具调用步数", String.valueOf(prefs.maxSteps()),
                InputType.TYPE_CLASS_NUMBER);
        allowWriteCb = ui.check(Prefs.TXT_ALLOW_WRITE, prefs.allowWrite());
        body.addView(allowWriteCb);
        body.addView(ui.saveButton(new Runnable() {
            public void run() {
                save();
            }
        }));
        return body;
    }

    /** 把当前口径照到两个按钮上：选中的亮、另一个灰。 */
    private void syncSourceMode() {
        boolean primary = !"any".equals(prefs.sourceMode());
        if (srcPrimaryPill != null) ui.stylePill(srcPrimaryPill, primary);
        if (srcAnyPill != null) ui.stylePill(srcAnyPill, !primary);
    }

    /** 只读本页控件写配置；页面没建过时控件为空，此时一律沿用已存值。 */
    public void save() {        prefs.setI(Prefs.K_RESULTS, SettingRule.in(raw(resultsEt), prefs.i(Prefs.K_RESULTS, 5), 1, Integer.MAX_VALUE));
        prefs.setI(Prefs.K_STEPS, SettingRule.in(raw(stepsEt), prefs.i(Prefs.K_STEPS, 4), 1, Integer.MAX_VALUE));
        prefs.setI(Prefs.K_RESEARCH_ROUNDS, SettingRule.in(raw(roundsEt), prefs.i(Prefs.K_RESEARCH_ROUNDS, 3), 1, Integer.MAX_VALUE));
        prefs.setI(Prefs.K_EV_BUDGET, SettingRule.in(raw(budgetEt), prefs.i(Prefs.K_EV_BUDGET, 4200), 500, Integer.MAX_VALUE));
        prefs.setI(Prefs.K_EV_SEGS, SettingRule.in(raw(segsEt), prefs.i(Prefs.K_EV_SEGS, 6), 1, Integer.MAX_VALUE));
        prefs.setI(Prefs.K_DRILL, SettingRule.in(raw(drillEt), prefs.i(Prefs.K_DRILL, 1), 0, Integer.MAX_VALUE));
        prefs.setI(Prefs.K_SEARCH_TIMEOUT, SettingRule.in(raw(timeoutEt), prefs.i(Prefs.K_SEARCH_TIMEOUT, 22000), 1000, Integer.MAX_VALUE));
        if (dedupEt != null) {
            prefs.setI(Prefs.K_DEDUP_MIN, SettingRule.in(raw(dedupEt), prefs.i(Prefs.K_DEDUP_MIN, 0), 0, Integer.MAX_VALUE));
        }
        if (rsCallsEt != null) {
            prefs.setI(Prefs.K_RS_CALLS, SettingRule.in(raw(rsCallsEt), prefs.i(Prefs.K_RS_CALLS, 0), 0, Integer.MAX_VALUE));
        }
        if (rsCacheEt != null) {
            prefs.setI(Prefs.K_RS_CACHE_MIN, SettingRule.in(raw(rsCacheEt), prefs.i(Prefs.K_RS_CACHE_MIN, 0), 0, Integer.MAX_VALUE));
        }
        if (parEt != null) {
            prefs.setI(Prefs.K_RESEARCH_PAR, SettingRule.in(raw(parEt), prefs.i(Prefs.K_RESEARCH_PAR, 0), 0, Integer.MAX_VALUE));
        }
        if (fanEt != null) {
            prefs.setI(Prefs.K_RESEARCH_FAN, SettingRule.in(raw(fanEt), prefs.i(Prefs.K_RESEARCH_FAN, 3), 0, 3));
        }
        if (evSegEt != null) {
            prefs.setI(Prefs.K_EV_SEG, SettingRule.in(raw(evSegEt), prefs.i(Prefs.K_EV_SEG, 2000), 0, Integer.MAX_VALUE));
        }
        if (evTotalEt != null) {
            prefs.setI(Prefs.K_EV_TOTAL, SettingRule.in(raw(evTotalEt), prefs.i(Prefs.K_EV_TOTAL, 24000), 0, Integer.MAX_VALUE));
        }
        if (rsWaitEt != null) {
            prefs.setI(Prefs.K_RS_WAIT, SettingRule.in(raw(rsWaitEt), prefs.i(Prefs.K_RS_WAIT, 0), 0, Integer.MAX_VALUE));
        }
        if (pageCacheEt != null) {
            prefs.setI(Prefs.K_PAGE_CACHE_MIN, SettingRule.in(raw(pageCacheEt), prefs.i(Prefs.K_PAGE_CACHE_MIN, 360), 0, Integer.MAX_VALUE));
        }
        if (mixedCb != null) prefs.setB(Prefs.K_WEB_MIXED_CONTENT, mixedCb.isChecked());
        if (tpcCb != null) prefs.setB(Prefs.K_WEB_THIRD_PARTY_COOKIE, tpcCb.isChecked());
        prefs.setStr(Prefs.K_PROXY, editStr(proxyEt, prefs.str(Prefs.K_PROXY, "")));
        Util.configureProxy(prefs.str(Prefs.K_PROXY, ""));
        if (firstPartyCb != null) prefs.setB(Prefs.K_FIRSTPARTY, firstPartyCb.isChecked());
        if (autoTuneCb != null) prefs.setB(Prefs.K_AUTO_TUNE, autoTuneCb.isChecked());
        if (purifyCb != null) prefs.setB(Prefs.K_PURIFY, purifyCb.isChecked());
        if (purifyStrictCb != null) prefs.setB(Prefs.K_PURIFY_STRICT, purifyStrictCb.isChecked());
        if (allowWriteCb != null) prefs.setB(Prefs.K_ALLOW_WRITE, allowWriteCb.isChecked());
        if (searxEt != null) {
            String base = searxEt.getText().toString().trim();
            if (base.length() > 0 && !base.startsWith("http")) base = "http://" + base;
            prefs.setStr(Prefs.K_SEARX_BASE, base);
        }
    }

    /** 把机型推荐值回填到本页输入框（不动用户手填的其它项）。 */
    public void fillTuned(DeviceProfile p) {
        if (p == null) return;
        if (roundsEt != null) roundsEt.setText(String.valueOf(p.rounds));
        if (budgetEt != null) budgetEt.setText(String.valueOf(p.evidenceBudget));
        if (segsEt != null) segsEt.setText(String.valueOf(p.evidenceSegments));
        if (drillEt != null) drillEt.setText(String.valueOf(p.drillPages));
        if (deviceInfo != null) deviceInfo.setText(p.deviceLine() + "\n" + p.summary());
    }

    public void refreshEngine() {
        if (engineView != null) {
            engineView.setText("当前引擎：" + SettingsView.engineLabel(prefs.engineName()));
        }
    }

    public void refreshAdRuleStatus() {
        if (adRuleView != null) adRuleView.setText("当前规则：" + AdBlock.ruleStatus());
    }

    /** 一键检测：真跑搜索源 + 报规则计数 + 跑引用校验，结果直接显示在本页。 */
    public void runWebCheck() {
        if (webCheckView == null) return;
        webCheckView.setText("检测中…（会真的发请求，不要退出）");
        new Thread(new Runnable() {
            @Override
            public void run() {
                String o;
                try {
                    o = SettingsLogPage.compact(SelfCheck.all(ctx)) + "\n\n规则：" + AdBlock.ruleStatus()
                            + "\n完整明细在「日志与自检 → 全部跑一遍」和 files/debug_selfcheck.txt。";
                } catch (Throwable t) {
                    o = "检测失败：" + t;
                }
                final String out = o;
                main.post(new Runnable() {
                    @Override
                    public void run() {
                        if (webCheckView == null) return;
                        webCheckView.setText(out);
                        webCheckView.setTextColor(out.matches("(?s).*FAIL\\s*[1-9].*")
                                ? ctx.getResources().getColor(R.color.danger)
                                : ctx.getResources().getColor(R.color.ok));
                    }
                });
            }
        }).start();
    }

    /** 代理状态一句话说明：没配就是直连，配了就看能不能真拿到字节。 */
    private String proxyHint() {
        String hp = prefs.str(Prefs.K_PROXY, "");
        if (hp == null || hp.trim().length() == 0) {
            return "当前：直连（不走代理）。若手机开着 Clash 但只代了别的 App，这里填 127.0.0.1:7890 就能让本 App 也走代理。";
        }
        return "当前：走代理 " + hp.trim() + "（App 内所有抓页/搜索都经它；网页搜索那一路若失败会自动回落直连）";
    }

    private static String editStr(EditText et, String def) {
        if (et == null) return def;
        return et.getText().toString().trim();
    }

    private static String raw(EditText et) {
        return et == null ? null : et.getText().toString();
    }

    public void refreshProxyHint() {
        if (proxyView != null) proxyView.setText(proxyHint());
    }

    // ------------------------------------------------------------ Lightpanda 内核

    private TextView lpView;
    private volatile boolean lpBusy = false;

    /**
     * AI 浏览器内核（Lightpanda）。和浏览器 tab 完全两码事：
     * 这里装的是给 AI 指挥的内核，能连续 打开 → 看结构 → 点 → 填 → 提交 → 翻页，还能跑脚本。
     */
    private LinearLayout buildLightpandaCard() {
        LinearLayout box = new LinearLayout(ctx);
        box.setOrientation(LinearLayout.VERTICAL);
        box.addView(ui.groupLabel("AI 浏览器内核（Lightpanda）"));
        box.addView(ui.hint("官方那套 headless 浏览器。它是 glibc 程序，安卓原生跑不了（官方明说没有 Android 构建），"
                + "所以装进 Ubuntu 底座里跑：底座约 30M，内核约 72M。装好后 AI 能自己翻页、点链接、"
                + "填表提交、滚屏、跑脚本——不是只读正文。"));
        lpView = ui.hint(Lightpanda.state(ctx));
        box.addView(lpView);

        LinearLayout r1 = new LinearLayout(ctx);
        r1.setOrientation(LinearLayout.HORIZONTAL);
        r1.addView(ui.button("装底座", new OnClickListener() {
            @Override
            public void onClick(View v) {
                if (lpBusy) return;
                if (BaseRoot.installed(ctx)) {
                    toast("底座已在，直接下内核就行");
                    return;
                }
                lpBusy = true;
                lp("正在下载 Ubuntu 底座（约 30M）…");
                new Thread(new Runnable() {
                    @Override
                    public void run() {
                        try {
                            BaseRoot.install(ctx, new BaseRoot.Progress() {
                                @Override
                                public void on(String stage, long done, long total) {
                                    lp(stage + (total > 0
                                            ? "  " + (done / 1048576) + "/" + (total / 1048576) + " MB"
                                            : ""));
                                }
                            }, null);
                            lp("底座装好了：" + BaseRoot.state(ctx) + "。接着点「下内核」");
                        } catch (Throwable t) {
                            lp("底座安装失败：" + msg(t));
                        } finally {
                            lpBusy = false;
                        }
                    }
                }, "lp-root").start();
            }
        }));
        r1.addView(ui.button("下内核", new OnClickListener() {
            @Override
            public void onClick(View v) {
                if (lpBusy) return;
                if (!BaseRoot.installed(ctx)) {
                    toast("先装底座：内核要放进底座里才跑得起来");
                    return;
                }
                lpBusy = true;
                lp("正在下载 Lightpanda 内核（约 72M，断了再点会接着下）…");
                new Thread(new Runnable() {
                    @Override
                    public void run() {
                        try {
                            Lightpanda.download(ctx, new Lightpanda.Progress() {
                                @Override
                                public void on(String stage, long done, long total) {
                                    lp(stage + (total > 0
                                            ? "  " + (done / 1048576) + "/" + (total / 1048576) + " MB"
                                            : ""));
                                }
                            });
                            lp("内核就位：" + Lightpanda.state(ctx) + "\n点「试一下」跑个真实网页验证。");
                        } catch (Throwable t) {
                            lp("内核下载失败：" + msg(t) + "\n再点一次会从断点接着下。");
                        } finally {
                            lpBusy = false;
                        }
                    }
                }, "lp-bin").start();
            }
        }));
        box.addView(r1);

        LinearLayout r2 = new LinearLayout(ctx);
        r2.setOrientation(LinearLayout.HORIZONTAL);
        r2.addView(ui.button("试一下", new OnClickListener() {
            @Override
            public void onClick(View v) {
                if (lpBusy) return;
                if (!Lightpanda.installed(ctx)) {
                    toast("内核还没装好");
                    return;
                }
                lpBusy = true;
                lp("正在用内核打开 bing：先 goto，再取正文（走的就是 AI 平时那条常驻通道）…");
                new Thread(new Runnable() {
                    @Override
                    public void run() {
                        String rep;
                        try {
                            Lightpanda.Mcp m = Lightpanda.Mcp.get();
                            m.call(ctx, "goto", "{\"url\":\"https://cn.bing.com\",\"timeout\":25000}");
                            String md = m.call(ctx, "markdown", "{\"maxBytes\":1500}");
                            String s = md == null ? "" : md.trim();
                            if (s.length() > 900) s = s.substring(0, 900) + "\n…（后面省略）";
                            rep = "常驻网页会话跑通了，抓回的正文：\n" + s;
                        } catch (Throwable t) {
                            rep = "常驻通道没跑通：" + msg(t);
                            try {
                                String f = Lightpanda.once(ctx,
                                        "/opt/lightpanda fetch --dump markdown https://cn.bing.com 2>&1 | head -c 700", 90);
                                rep += "\n\n退回单次抓取的结果：\n" + f.trim();
                            } catch (Throwable t2) {
                                rep += "\n单次抓取也失败：" + msg(t2);
                            }
                        }
                        lp(rep);
                        lpBusy = false;
                    }
                }, "lp-test").start();
            }
        }));
        r2.addView(ui.button("关会话", new OnClickListener() {
            @Override
            public void onClick(View v) {
                Lightpanda.Mcp.get().stop();
                toast("网页会话已关，下次调用会重开");
            }
        }));
        box.addView(r2);
        return box;
    }

    private void lp(final String text) {
        main.post(new Runnable() {
            @Override
            public void run() {
                if (lpView != null) lpView.setText(text);
            }
        });
    }

    private void toast(String s) {
        android.widget.Toast.makeText(ctx, s, android.widget.Toast.LENGTH_SHORT).show();
    }

    private static String msg(Throwable t) {
        String m = t.getMessage();
        return m == null || m.length() == 0 ? t.toString() : m;
    }
}
