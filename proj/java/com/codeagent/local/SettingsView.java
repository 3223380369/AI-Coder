package com.codeagent.local;

import android.app.AlertDialog;
import android.content.Context;
import android.content.res.ColorStateList;
import android.graphics.Typeface;
import android.graphics.drawable.GradientDrawable;
import android.graphics.drawable.RippleDrawable;
import android.text.InputType;
import android.view.Gravity;
import android.view.View;
import android.widget.CheckBox;
import android.widget.EditText;
import android.widget.FrameLayout;
import android.widget.LinearLayout;
import android.widget.RadioButton;
import android.widget.RadioGroup;
import android.widget.ScrollView;
import android.widget.TextView;
import android.widget.Toast;

import java.io.File;

/**
 * 设置页（分多级）。
 *
 * <p>一级是「分类卡片」总览：状态卡 + 七张入口卡；点进去是二级页，每个二级页只放一类参数，
 * 顶栏固定「‹ 设置」返回和「保存」。样式按 Material 3 Expressive 的取向做：大圆角分组容器、
 * 深色分层表面、强调排版（分组小标题加字距）、按钮按下有水波纹。
 * 所有输入框在启动时就全部建好（页面只切可见性），所以「保存全部设置」不会漏项。
 */
public class SettingsView extends LinearLayout {

    public interface Host {
        void pickGgufFile();

        void pickMmprojFile();

        void downloadModel(String url, String fileName);

        /** 从公开仓库同步广告/垃圾规则（EasyList China、uBO uAssets、AdGuard 中文）。 */
        void syncAdRules();

        void unloadModel();

        void onSaved();

        /** 选 whisper ggml 模型（音频转写用）。 */
        void pickAsrModel();

        /** 直接下载推荐的 whisper 模型（ggml-small-q5_1，190MB）。 */
        void downloadAsrModel();

        /** 用一句话试听系统朗读。 */
        void ttsPreview();

        /** 选音频投影器（Omni 的 mmproj，原生音频理解用）。 */
        void pickAudioMmproj();

        /** 下载 Omni 3B 的 Q8 音频投影器（约 1.5GB）。 */
        void downloadAudioMmproj();

        /** 在 App 里直接看日志文件（name 是 files/ 下的文件名）。 */
        void showLog(String name);

        /** 按当前配置重新启停本地 API，并把真实监听状态回填到页面。 */
        void syncHttp();

        /** 清空所有调试日志。 */
        void clearLogs();

        /** 只清对话历史（内存 + chat.json + 界面），模型/设置/工作区不动。 */
        void clearChatHistory();

        /** 清空工作区文件。 */
        void clearWorkspace();

        /** 全部清空：对话 + 日志 + 工作区，模型文件保留。 */
        void factoryReset();

        /** 数据用量一行话，给「数据与清理」卡片做副标题。 */
        String dataSummary();

        /** 选本地文档（多选）导入 files/docs，供知识库索引。 */
        void pickDocs();

        /** 给某个子智能体角色导入 gguf（系统文件选择器，导入后自动填好路径）。 */
        void pickSubModel(String role);

        /** 导出备份（配置 + 会话 + 模型清单）到用户选的文件。 */
        void exportBackup();

        /** 从备份 zip 恢复配置与会话。 */
        void importBackup();
    }

    private static final String[] PAGE_TITLES = {
            "设置", "模型与推理", "联网研究", "音频与附件",
            "运行环境", "日志与自检", "数据与清理", "关于", "知识库", "子智能体", "API 服务",
            "备份与恢复", "模型文件管理", "生成与媒体"};

    private final Context ctx;
    private final Prefs prefs;
    private final Host host;

    // 顶栏
    private TextView backView;
    private TextView titleView;
    private TextView saveTop;

    // 页面容器（0 总览，1..8 二级页）
    private final View[] pages = new View[14];
    private int curPage = 0;

    // 总览卡片副标题（保存后要刷）
    private final TextView[] hubSubs = new TextView[9];
    private TextView hubMode, hubModel, hubCtx, hubMem;
    private TextView hubDataCard;

    private TextView modelPathView;
    private TextView mmprojView;
    private CheckBox visionCb;
    // 音频
    private CheckBox asrCb;
    private TextView asrView;
    private EditText asrLangEt;
    private CheckBox ttsCb;
    private EditText ttsRateEt;
    private CheckBox attachCb;
    private CheckBox audioNativeCb;
    // 生成与媒体（出图）
    private CheckBox imageCb;
    // 工具开关：网页渲染与语音合成成文件
    private CheckBox renderToolCb;
    private CheckBox sayToolCb;
    private EditText imageWEt;
    private EditText imageHEt;
    private EditText imageApiEt;
    private EditText imageKeyEt;
    private TextView imageTestOut;
    private volatile boolean imageTestBusy = false;
    private RadioGroup imageEngineRg;
    private EditText imageLocalModelEt;
    private EditText imageLocalVaeEt;
    private EditText imageLocalStepsEt;
    private EditText imageLocalThreadsEt;
    private EditText imageLocalSamplerEt;
    private EditText imageLocalNegativeEt;
    private EditText imageLocalTimeoutEt;
    private TextView imageLocalState;
    // 打开设置页时的多媒体开关快照：保存时如果这几项变了，必须卸载模型重挂投影器，
    // 否则 mtmd 还挂着旧文件，用户会以为“改了没生效”。
    private boolean origVision, origAudioNative;
    private String origProj = "", origAudioMp = "";
    private TextView audioMpView;
    private TextView audioInfo;
    private String ttsInfo = "";
    private EditText ctxEt;
    private EditText threadsEt;
    private EditText tempEt;
    private EditText topPEt;
    private EditText repeatEt;
    private EditText maxTokEt;
    private EditText genTimeoutEt;
    private EditText baseEt;
    private EditText keyEt;
    private EditText rmodelEt;
    private EditText resultsEt;
    private EditText stepsEt;
    private EditText extraEt;
    private EditText roundsEt;
    private EditText budgetEt;
    private EditText segsEt;
    private EditText drillEt;
    private EditText timeoutEt;
    private EditText proxyEt;
    private TextView proxyView;
    private CheckBox firstPartyCb;
    private CheckBox autoTuneCb;
    private CheckBox purifyCb;
    private CheckBox purifyStrictCb;
    private TextView deviceInfo;
    private CheckBox allowWriteCb;
    private CheckBox noThinkCb;
    private TextView modeLocal;
    private TextView modeRemote;
    private TextView engineView;
    private TextView adRuleView;
    private TextView headerMeta;
    private TextView webCheckView;
    private TextView engineInfo;
    // 知识库
    private CheckBox kbCb;
    private EditText kbTopEt;
    private TextView kbInfo;
    // SearXNG
    private EditText searxEt;
    // 空闲卸载
    private CheckBox idleCb;
    private EditText idleMinEt;
    // 子智能体 / 视频线
    private CheckBox subCb;
    private EditText subReaderEt, subCoderEt, subVisionEt, subPlannerEt, subCtxEt, vidFramesEt;
    private TextView subMemHint;
    // 本地 API
    private CheckBox httpCb;
    private EditText httpPortEt;
    private CheckBox httpLanCb;
    private EditText httpTokenEt;
    private TextView httpStatusTv;

    /** 自检结果输出（日志页）。 */
    private TextView selfCheckOut;

    public SettingsView(Context c, Prefs prefs, Host host) {
        super(c);
        this.ctx = c;
        this.prefs = prefs;
        this.host = host;
        this.origVision = prefs.visionOn();
        this.origAudioNative = prefs.audioNative();
        this.origProj = prefs.mmprojPath();
        this.origAudioMp = prefs.audioMmproj();
        setOrientation(VERTICAL);
        setBackgroundColor(getResources().getColor(R.color.bg));

        addView(buildHeader(), new LinearLayout.LayoutParams(
                LinearLayout.LayoutParams.MATCH_PARENT, LinearLayout.LayoutParams.WRAP_CONTENT));

        FrameLayout pageHost = new FrameLayout(ctx);
        addView(pageHost, new LinearLayout.LayoutParams(
                LinearLayout.LayoutParams.MATCH_PARENT, 0, 1f));

        pages[0] = holder(0);
        pages[1] = holder(1);
        pages[2] = holder(2);
        pages[3] = holder(3);
        pages[4] = holder(4);
        pages[5] = holder(5);
        pages[6] = holder(6);
        pages[7] = holder(7);
        pages[8] = holder(8);
        pages[9] = holder(9);
        pages[10] = holder(10);
        pages[11] = holder(11);
        pages[12] = holder(12);
        for (View v : pages) {
            pageHost.addView(v, new FrameLayout.LayoutParams(
                    FrameLayout.LayoutParams.MATCH_PARENT, FrameLayout.LayoutParams.MATCH_PARENT));
        }

        syncMode();
        refreshEngine();
        rebuildInfo();
        open(0);
    }

    /**
     * 页面按需构建：13 个页面全部在 onCreate 里 build 一遍，会把 4G 模型的 gguf 头、日志、
     * 目录体积反复读一遍，冷启动直接卡 20 秒。这里先只放空壳，点进哪页再建哪页。
     */
    private FrameLayout holder(int idx) {
        FrameLayout fl = new FrameLayout(ctx);
        fl.setTag("page-" + idx);
        return fl;
    }

    private void ensurePage(int idx) {
        if (idx < 0 || idx >= pages.length) return;
        View v = pages[idx];
        if (!(v instanceof FrameLayout) || ((FrameLayout) v).getChildCount() > 0) return;
        FrameLayout host = (FrameLayout) v;
        host.addView(wrapPage(buildPage(idx)), new FrameLayout.LayoutParams(
                FrameLayout.LayoutParams.MATCH_PARENT, FrameLayout.LayoutParams.MATCH_PARENT));
        // 建完立刻按真实状态回填一次，避免首次进来看到空数字
        if (idx == 1) {
            rebuildInfo();
            refreshEngine();
            refreshMmproj();
            syncMode();
        } else if (idx == 3) {
            refreshAudioInfo();
        } else if (idx == 10) {
            // 之前状态只在启停时回填；页面懒加载到得晚，会一直停在“读取中…”。
            SettingsView.this.host.syncHttp();
        } else if (idx == 7) {
            rebuildInfo();
        } else if (idx == 8) {
            refreshKb();
        }
    }

    private LinearLayout buildPage(int idx) {
        switch (idx) {
            case 1: return buildModelPage();
            case 2: return buildWebPage();
            case 3: return buildAudioPage();
            case 4: return buildEnvPage();
            case 5: return buildLogPage();
            case 6: return buildCleanPage();
            case 7: return buildAboutPage();
            case 8: return buildKbPage();
            case 9: return buildSubPage();
            case 10: return buildHttpPage();
            case 11: return buildBackupPage();
            case 12: return buildModelMgrPage();
            case 13: return buildImagePage();
            default: return buildHub();
        }
    }

    // ---------------------------------------------------------------- 顶栏

    private View buildHeader() {
        LinearLayout bar = new LinearLayout(ctx);
        bar.setOrientation(HORIZONTAL);
        bar.setGravity(Gravity.CENTER_VERTICAL);
        LinearLayout pkg = new LinearLayout(ctx);
        pkg.setOrientation(LinearLayout.VERTICAL);
        int p = Util.dp(ctx, 12);
        bar.setPadding(p, Util.dp(ctx, 5), p, Util.dp(ctx, 5));
        bar.setBackgroundColor(getResources().getColor(R.color.bgTop));
        pkg.addView(bar, new LinearLayout.LayoutParams(
                LinearLayout.LayoutParams.MATCH_PARENT, LinearLayout.LayoutParams.WRAP_CONTENT));

        backView = new TextView(ctx);
        backView.setText("‹");
        backView.setTextSize(24f);
        backView.setTypeface(Typeface.DEFAULT_BOLD);
        backView.setTextColor(getResources().getColor(R.color.text));
        backView.setPadding(Util.dp(ctx, 6), 0, Util.dp(ctx, 10), 0);
        backView.setOnClickListener(new OnClickListener() {
            @Override
            public void onClick(View v) {
                if (curPage != 0) open(0);
            }
        });
        bar.addView(backView);

        titleView = new TextView(ctx);
        titleView.setText("设置");
        titleView.setTextSize(17f);
        titleView.setTypeface(Typeface.DEFAULT_BOLD);
        titleView.setTextColor(getResources().getColor(R.color.text));
        bar.addView(titleView);

        headerMeta = new TextView(ctx);
        headerMeta.setTextSize(10f);
        headerMeta.setTextColor(getResources().getColor(R.color.sub));
        headerMeta.setGravity(Gravity.END | Gravity.CENTER_VERTICAL);
        headerMeta.setSingleLine(true);
        headerMeta.setEllipsize(android.text.TextUtils.TruncateAt.END);
        headerMeta.setText(headerMetaText());
        LinearLayout.LayoutParams mp = new LinearLayout.LayoutParams(0,
                LinearLayout.LayoutParams.WRAP_CONTENT, 1f);
        mp.setMargins(Util.dp(ctx, 8), 0, Util.dp(ctx, 8), 0);
        bar.addView(headerMeta, mp);

        saveTop = new TextView(ctx);
        saveTop.setText("保存全部");
        saveTop.setTextSize(13f);
        saveTop.setTypeface(Typeface.DEFAULT_BOLD);
        saveTop.setGravity(Gravity.CENTER);
        saveTop.setTextColor(0xFFFFFFFF);
        saveTop.setPadding(Util.dp(ctx, 16), Util.dp(ctx, 8), Util.dp(ctx, 16), Util.dp(ctx, 8));
        saveTop.setBackground(roundFill(getResources().getColor(R.color.accent), 18, true));
        saveTop.setOnClickListener(new OnClickListener() {
            @Override
            public void onClick(View v) {
                saveAll();
                open(0);
            }
        });
        bar.addView(saveTop);
        View hair = new View(ctx);
        hair.setBackgroundColor(getResources().getColor(R.color.cardAlt));
        pkg.addView(hair, new LinearLayout.LayoutParams(
                LinearLayout.LayoutParams.MATCH_PARENT, Util.dp(ctx, 1)));
        return pkg;
    }

    /** 顶栏右侧那行硬信息：本地/云端 · 模型名 · 上下文 · 线程。用空出来的空间，不再留白。 */
    private String headerMetaText() {
        String path = prefs.modelPath();
        String model = path.length() == 0 ? "未绑定模型" : new File(path).getName();
        if (model.endsWith(".gguf")) model = model.substring(0, model.length() - 5);
        if (model.length() > 16) model = model.substring(0, 14) + "…";
        int ctx = prefs.i(Prefs.K_CTX, 4096);
        String ctxS = ctx >= 1024 ? Math.round(ctx / 1024f) + "K" : String.valueOf(ctx);
        // 顶栏上方那枚状态 chip 已经显示完整模型名，这里不再重复，只放真正会变的运行参数，
        // 否则「模型名 + ctx + 线程 + 保存按钮」在窄屏上一定被截断。
        return (prefs.isLocal() ? "本地 · ctx" + ctxS : "云端 · " + model)
                + " · " + prefs.i(Prefs.K_THREADS, 4) + "线程";
    }

    /** 规则同步完成后由 MainActivity 回调，把数量刷到页面上。 */
    public void refreshAdRuleStatus() {
        if (adRuleView != null) adRuleView.setText("当前规则：" + AdBlock.ruleStatus());
    }

    private ScrollView wrapPage(LinearLayout body) {
        ScrollView sv = new ScrollView(ctx);
        sv.setFillViewport(true);
        sv.setClipToPadding(false);
        sv.addView(body, new ScrollView.LayoutParams(
                ScrollView.LayoutParams.MATCH_PARENT, ScrollView.LayoutParams.WRAP_CONTENT));
        return sv;
    }

    private LinearLayout newBody() {
        LinearLayout body = new LinearLayout(ctx);
        body.setOrientation(VERTICAL);
        int p = Util.dp(ctx, 14);
        body.setPadding(p, Util.dp(ctx, 6), p, Util.dp(ctx, 28));
        return body;
    }

    // ---------------------------------------------------------------- 一级：总览

    private LinearLayout buildHub() {
        LinearLayout body = newBody();

        // ---- 状态卡：一眼看到「现在用什么模型、多少上下文、还能吃多少内存」
        LinearLayout status = new LinearLayout(ctx);
        status.setOrientation(VERTICAL);
        int sp = Util.dp(ctx, 16);
        status.setPadding(sp, sp, sp, sp);
        GradientDrawable g = new GradientDrawable(GradientDrawable.Orientation.TL_BR,
                new int[]{0xFF1B3A63, getResources().getColor(R.color.card)});
        g.setCornerRadius(Util.dp(ctx, 26));
        g.setStroke(Util.dp(ctx, 1), 0x334C8DFF);
        status.setBackground(g);
        LinearLayout.LayoutParams slp = new LinearLayout.LayoutParams(
                LinearLayout.LayoutParams.MATCH_PARENT, LinearLayout.LayoutParams.WRAP_CONTENT);
        slp.topMargin = Util.dp(ctx, 10);
        slp.bottomMargin = Util.dp(ctx, 6);
        body.addView(status, slp);

        TextView eyebrow = new TextView(ctx);
        eyebrow.setText("AI 码匠 · 本地推理");
        eyebrow.setTextSize(11f);
        eyebrow.setLetterSpacing(0.14f);
        eyebrow.setTextColor(getResources().getColor(R.color.sub));
        status.addView(eyebrow);

        hubModel = new TextView(ctx);
        hubModel.setText("未选择模型");
        hubModel.setTextSize(23f);
        hubModel.setTypeface(Typeface.DEFAULT_BOLD);
        hubModel.setTextColor(getResources().getColor(R.color.text));
        hubModel.setPadding(0, Util.dp(ctx, 4), 0, Util.dp(ctx, 2));
        status.addView(hubModel);

        hubMode = new TextView(ctx);
        hubMode.setText("本地 GGUF");
        hubMode.setTextSize(11.5f);
        hubMode.setTextColor(0xFF9CC4FF);
        status.addView(hubMode);

        LinearLayout stats = new LinearLayout(ctx);
        stats.setOrientation(HORIZONTAL);
        LinearLayout.LayoutParams statsLp = new LinearLayout.LayoutParams(
                LinearLayout.LayoutParams.MATCH_PARENT, LinearLayout.LayoutParams.WRAP_CONTENT);
        statsLp.topMargin = Util.dp(ctx, 14);
        status.addView(stats, statsLp);
        hubCtx = statCell(stats, "上下文", "—");
        TextView th = statCell(stats, "线程", "—");
        th.setTag("threads");
        hubMem = statCell(stats, "可用内存", "—");
        statCell(stats, "核心", String.valueOf(Runtime.getRuntime().availableProcessors()));

        body.addView(groupLabel("设置分类"));

        navCard(body, "🧠", "模型与推理", "模型文件、视觉投影器、采样参数、云端 API", 1);
        navCard(body, "🌐", "联网研究", "搜索引擎、证据预算、代理、网页净化", 2);
        navCard(body, "🧩", "子智能体", "按角色挂小模型：读页 / 写码 / 看视频帧 / 做计划", 9);
        navCard(body, "🔌", "API 服务", "把手机模型开成 Ollama / OpenAI 兼容接口", 10);
        navCard(body, "💾", "备份与恢复", "配置 + 会话 + 模型清单，一键导出/导入", 11);
        navCard(body, "🗂", "模型文件管理", "看清每个文件的体积与角色，设主模型 / 删除", 12);
        navCard(body, "🎨", "生成与媒体", "手机出图（在线通道）、尺寸、自定义接口", 13);
        navCard(body, "📚", "知识库（RAG）", "把工作区文档建成向量索引，提问时自动引用", 8);
        navCard(body, "🎧", "音频与附件", "本地转写、系统朗读、原生音频、📎 附件", 3);
        navCard(body, "🧪", "运行环境", "Linux 沙箱装 Node/gcc、网络诊断", 4);
        navCard(body, "📜", "日志与自检", "流水线 / 检索 / 证据 / 崩溃等日志在手机上直接看 + 一键自检", 5);
        navCard(body, "🧹", "数据与清理", "一键清空对话、日志、工作区", 6);
        navCard(body, "ℹ️", "关于", "版本、原生库、设备与工作区路径", 7);

        return body;
    }

    private TextView statCell(LinearLayout parent, String label, String value) {
        LinearLayout col = new LinearLayout(ctx);
        col.setOrientation(VERTICAL);
        parent.addView(col, new LinearLayout.LayoutParams(0, LinearLayout.LayoutParams.WRAP_CONTENT, 1f));
        TextView v = new TextView(ctx);
        v.setText(value);
        v.setTextSize(16f);
        v.setTypeface(Typeface.DEFAULT_BOLD);
        v.setTextColor(getResources().getColor(R.color.text));
        col.addView(v);
        TextView l = new TextView(ctx);
        l.setText(label);
        l.setTextSize(10.5f);
        l.setTextColor(getResources().getColor(R.color.sub));
        col.addView(l);
        return v;
    }

    /** 一张入口卡：左边图标块、中间标题+副标题、右边箭头；整块可点，按下有水波。 */
    private void navCard(LinearLayout parent, String icon, String title, String sub, final int to) {
        LinearLayout card = new LinearLayout(ctx);
        card.setOrientation(HORIZONTAL);
        card.setGravity(Gravity.CENTER_VERTICAL);
        int p = Util.dp(ctx, 14);
        card.setPadding(p, p, p, p);
        card.setBackground(roundFill(getResources().getColor(R.color.card), 22, true));
        LinearLayout.LayoutParams lp = new LinearLayout.LayoutParams(
                LinearLayout.LayoutParams.MATCH_PARENT, LinearLayout.LayoutParams.WRAP_CONTENT);
        lp.bottomMargin = Util.dp(ctx, 9);
        parent.addView(card, lp);

        TextView ic = new TextView(ctx);
        ic.setText(icon);
        ic.setTextSize(18f);
        ic.setGravity(Gravity.CENTER);
        GradientDrawable ig = new GradientDrawable();
        ig.setColor(getResources().getColor(R.color.cardAlt));
        ig.setCornerRadius(Util.dp(ctx, 14));
        ic.setBackground(ig);
        card.addView(ic, new LinearLayout.LayoutParams(Util.dp(ctx, 44), Util.dp(ctx, 44)));

        LinearLayout text = new LinearLayout(ctx);
        text.setOrientation(VERTICAL);
        LinearLayout.LayoutParams tlp = new LinearLayout.LayoutParams(0,
                LinearLayout.LayoutParams.WRAP_CONTENT, 1f);
        tlp.leftMargin = Util.dp(ctx, 12);
        card.addView(text, tlp);

        TextView t = new TextView(ctx);
        t.setText(title);
        t.setTextSize(15f);
        t.setTypeface(Typeface.DEFAULT_BOLD);
        t.setTextColor(getResources().getColor(R.color.text));
        text.addView(t);

        TextView s = new TextView(ctx);
        s.setText(sub);
        s.setTextSize(11.5f);
        s.setTextColor(getResources().getColor(R.color.sub));
        s.setPadding(0, Util.dp(ctx, 3), 0, 0);
        s.setMaxLines(2);
        text.addView(s);
        if (to >= 0 && to < hubSubs.length) hubSubs[to] = s;

        TextView arrow = new TextView(ctx);
        arrow.setText("›");
        arrow.setTextSize(20f);
        arrow.setTextColor(getResources().getColor(R.color.sub));
        arrow.setPadding(Util.dp(ctx, 6), 0, Util.dp(ctx, 2), 0);
        card.addView(arrow);

        card.setOnClickListener(new OnClickListener() {
            @Override
            public void onClick(View v) {
                open(to);
            }
        });
    }

    private void open(int idx) {
        curPage = idx;
        ensurePage(idx);
        for (int i = 0; i < pages.length; i++) {
            if (pages[i] != null) pages[i].setVisibility(i == idx ? VISIBLE : GONE);
        }
        backView.setVisibility(idx == 0 ? GONE : VISIBLE);
        titleView.setText(PAGE_TITLES[idx]);
        saveTop.setVisibility(idx >= 1 && idx != 12 ? VISIBLE : GONE);
        if (headerMeta != null) headerMeta.setText(headerMetaText());
        if (idx == 0) refreshHub();
        if (idx == 7) rebuildInfo();
    }

    /** 总览上的数字/一句话，全部按当前真实状态重算。 */
    private void refreshHub() {
        boolean local = prefs.isLocal();
        if (hubMode != null) {
            hubMode.setText(local ? "本地 GGUF · 推理在机内，联网研究按需出网"
                    : "云端 API · " + prefs.str(Prefs.K_RMODEL, "deepseek-chat"));
        }
        if (hubModel != null) {
            String mp = prefs.modelPath();
            if (!local) {
                hubModel.setText(prefs.str(Prefs.K_RMODEL, "deepseek-chat"));
            } else if (mp == null || mp.length() == 0) {
                hubModel.setText("未选择模型");
            } else {
                File f = new File(mp);
                hubModel.setText(f.getName().replace(".gguf", ""));
            }
        }
        if (hubCtx != null) hubCtx.setText(String.valueOf(prefs.i(Prefs.K_CTX, 4096)));
        DeviceProfile p = new DeviceProfile(ctx);
        if (hubMem != null) hubMem.setText(p.availMb + "M");
        TextView th = findThreadCell();
        if (th != null) th.setText(String.valueOf(prefs.i(Prefs.K_THREADS, p.threads)));
        if (hubSubs[1] != null) {
            hubSubs[1].setText("上下文 " + prefs.i(Prefs.K_CTX, 4096)
                    + " · 温度 " + prefs.f(Prefs.K_TEMP, 0.7f)
                    + (prefs.visionOn() ? " · 视觉开" : " · 视觉关"));
        }
        if (hubSubs[2] != null) {
            hubSubs[2].setText(engineLabel(prefs.engineName())
                    + " · 证据 " + prefs.evidenceBudget() + " 字 / " + prefs.evidenceSegments() + " 段");
        }
        if (hubSubs[3] != null) {
            hubSubs[3].setText((prefs.asrOn() ? "转写开" : "转写关")
                    + (prefs.ttsOn() ? " · 朗读开" : "")
                    + (prefs.audioNative() ? " · 原生音频开" : ""));
        }
        if (hubSubs[6] != null) hubSubs[6].setText(host == null ? "清空对话 / 日志 / 工作区" : host.dataSummary());
        if (hubSubs[8] != null) {
            int n = KnowledgeBase.count(ctx);
            hubSubs[8].setText((prefs.b("kb_on", true) ? "自动检索开" : "自动检索关")
                    + (n == 0 ? " · 还没有索引" : " · 已索引 " + n + " 段"));
        }
    syncMode();
    }

    private TextView findThreadCell() {
        // 状态卡里第二个格子是线程：按 tag 找回来，避免再多存一个字段
        View v = findViewWithTag("threads");
        return v instanceof TextView ? (TextView) v : null;
    }

    // ---------------------------------------------------------------- 二级：模型与推理

    private LinearLayout buildModelPage() {
        LinearLayout body = newBody();
        body.addView(groupLabel("推理模式"));
        LinearLayout modeRow = new LinearLayout(ctx);
        modeRow.setOrientation(HORIZONTAL);
        modeLocal = pill("本地 GGUF 模型", new OnClickListener() {
            @Override
            public void onClick(View v) {
                prefs.setStr(Prefs.K_MODE, "local");
                syncMode();
                refreshHub();
            }
        });
        modeRemote = pill("云端 API", new OnClickListener() {
            @Override
            public void onClick(View v) {
                prefs.setStr(Prefs.K_MODE, "remote");
                syncMode();
                refreshHub();
            }
        });
        modeRow.addView(modeLocal);
        modeRow.addView(modeRemote);
        body.addView(modeRow);

        body.addView(groupLabel("本地模型"));
        modelPathView = hint("未选择模型");
        body.addView(modelPathView);
        LinearLayout modelBtns = new LinearLayout(ctx);
        modelBtns.setOrientation(HORIZONTAL);
        modelBtns.addView(button("选择 .gguf", new OnClickListener() {
            @Override
            public void onClick(View v) {
                host.pickGgufFile();
            }
        }));
        modelBtns.addView(button("下载推荐", new OnClickListener() {
            @Override
            public void onClick(View v) {
                modelDialog();
            }
        }));
        modelBtns.addView(button("卸载内存", new OnClickListener() {
            @Override
            public void onClick(View v) {
                host.unloadModel();
            }
        }));
        body.addView(modelBtns);
        body.addView(hint("小屏机建议 1.5B / Q4_K_M（约 1GB）；16G 机型可上 3B～4B；"
                + "换 32G 机型可上 9B，上下文也会跟着自动放大。"));

        body.addView(groupLabel("图片理解（本地视觉）"));
        visionCb = check("启用图片理解（需要配套 mmproj 文件）", prefs.visionOn());
        body.addView(visionCb);
        mmprojView = hint("未选择 mmproj（视觉投影器）");
        body.addView(mmprojView);
        LinearLayout mmRow = new LinearLayout(ctx);
        mmRow.setOrientation(HORIZONTAL);
        mmRow.addView(button("选择 mmproj", new OnClickListener() {
            @Override
            public void onClick(View v) {
                host.pickMmprojFile();
            }
        }));
        mmRow.addView(button("清除", new OnClickListener() {
            @Override
            public void onClick(View v) {
                prefs.setStr(Prefs.K_MMPROJ, "");
                refreshMmproj();
                Toast.makeText(ctx, "已清除 mmproj", Toast.LENGTH_SHORT).show();
            }
        }));
        body.addView(mmRow);
        body.addView(hint("mmproj 必须和主模型同架构（Qwen2.5-VL 配 Qwen2.5-VL 的 mmproj）。"
                + "3B 视觉模型 + 投影器约占 2.7G 内存，8G 可用机建议上下文不超过 8192。"));

        body.addView(groupLabel("生成参数"));
        ctxEt = fieldGroup(body, "上下文长度 n_ctx", String.valueOf(prefs.i(Prefs.K_CTX, 4096)),
                InputType.TYPE_CLASS_NUMBER);
        threadsEt = fieldGroup(body, "线程数", String.valueOf(prefs.i(Prefs.K_THREADS, 4)),
                InputType.TYPE_CLASS_NUMBER);
        tempEt = fieldGroup(body, "温度 temperature", String.valueOf(prefs.f(Prefs.K_TEMP, 0.7f)),
                InputType.TYPE_CLASS_NUMBER | InputType.TYPE_NUMBER_FLAG_DECIMAL);
        topPEt = fieldGroup(body, "top_p", String.valueOf(prefs.f(Prefs.K_TOPP, 0.9f)),
                InputType.TYPE_CLASS_NUMBER | InputType.TYPE_NUMBER_FLAG_DECIMAL);
        repeatEt = fieldGroup(body, "重复惩罚 repeat_penalty", String.valueOf(prefs.f(Prefs.K_REPEAT, 1.1f)),
                InputType.TYPE_CLASS_NUMBER | InputType.TYPE_NUMBER_FLAG_DECIMAL);
        maxTokEt = fieldGroup(body, "单步最大输出 tokens", String.valueOf(prefs.i(Prefs.K_MAXTOK, 768)),
                InputType.TYPE_CLASS_NUMBER);
        genTimeoutEt = fieldGroup(body, "生成超时毫秒（0 = 不限制，只能手动停止）",
                String.valueOf(prefs.i(Prefs.K_GEN_TIMEOUT, 0)), InputType.TYPE_CLASS_NUMBER);
        noThinkCb = check("关闭 Qwen3 思考模式（更快、省 token）", prefs.noThink());
        body.addView(noThinkCb);
        extraEt = fieldGroup(body, "附加系统提示（可选）", prefs.str(Prefs.K_EXTRA, ""),
                InputType.TYPE_CLASS_TEXT | InputType.TYPE_TEXT_FLAG_MULTI_LINE);
        extraEt.setMinLines(2);

        body.addView(groupLabel("内存策略"));
        idleCb = check("空闲自动卸载模型（下次提问自动重载）", prefs.b("idle_unload", true));
        body.addView(idleCb);
        idleMinEt = fieldGroup(body, "空闲多少分钟后卸载（1–60）",
                String.valueOf(prefs.i("idle_min", 5)), InputType.TYPE_CLASS_NUMBER);
        body.addView(hint("8G 可用内存的机器建议开着：模型和 KV 缓存常驻会一直占 2～3G，"
                + "挂后台久了容易被系统杀掉；卸载后下一轮要重新加载（3B 模型约 3～8 秒）。"));

        body.addView(groupLabel("云端 API（可选）"));
        baseEt = fieldGroup(body, "Base URL", prefs.str(Prefs.K_BASE, "https://api.deepseek.com/v1"),
                InputType.TYPE_CLASS_TEXT | InputType.TYPE_TEXT_VARIATION_URI);
        keyEt = fieldGroup(body, "API Key", prefs.str(Prefs.K_KEY, ""), InputType.TYPE_CLASS_TEXT);
        rmodelEt = fieldGroup(body, "模型名", prefs.str(Prefs.K_RMODEL, "deepseek-chat"),
                InputType.TYPE_CLASS_TEXT);
        body.addView(saveButton());
        return body;
    }

    // ---------------------------------------------------------------- 二级：联网研究

    private LinearLayout buildWebPage() {
        LinearLayout body = newBody();
        body.addView(groupLabel("一键检测"));
        webCheckView = hint("点一下会真发请求：5 个搜索源 + 广告规则计数 + 引用校验，10 秒左右出结果。");
        body.addView(button("一键检测（搜索 / 规则 / 校验）", new OnClickListener() {
            @Override
            public void onClick(View v) {
                runWebCheck();
            }
        }));
        body.addView(webCheckView);
        body.addView(groupLabel("搜索引擎"));
        engineView = hint("当前引擎：" + engineLabel(prefs.engineName()));
        body.addView(engineView);
        LinearLayout engRow = new LinearLayout(ctx);
        engRow.setOrientation(HORIZONTAL);
        engRow.addView(button("Bing", new OnClickListener() {
            @Override
            public void onClick(View v) {
                prefs.setStr(Prefs.K_ENGINE, "bing");
                refreshEngine();
            }
        }));
        engRow.addView(button("360 搜索", new OnClickListener() {
            @Override
            public void onClick(View v) {
                prefs.setStr(Prefs.K_ENGINE, "so360");
                refreshEngine();
            }
        }));
        engRow.addView(button("DuckDuckGo", new OnClickListener() {
            @Override
            public void onClick(View v) {
                prefs.setStr(Prefs.K_ENGINE, "ddg");
                refreshEngine();
            }
        }));
        body.addView(engRow);
        LinearLayout engRow2 = new LinearLayout(ctx);
        engRow2.setOrientation(HORIZONTAL);
        engRow2.addView(button("GitHub 仓库", new OnClickListener() {
            @Override
            public void onClick(View v) {
                prefs.setStr(Prefs.K_ENGINE, "github");
                refreshEngine();
            }
        }));
        engRow2.addView(button("SearXNG", new OnClickListener() {
            @Override
            public void onClick(View v) {
                prefs.setStr(Prefs.K_ENGINE, "searx");
                refreshEngine();
            }
        }));
        engRow2.addView(button("Hacker News", new OnClickListener() {
            @Override
            public void onClick(View v) {
                prefs.setStr(Prefs.K_ENGINE, "hn");
                refreshEngine();
            }
        }));
        body.addView(engRow2);
        LinearLayout engRow3 = new LinearLayout(ctx);
        engRow3.setOrientation(HORIZONTAL);
        engRow3.addView(button("Stack Overflow", new OnClickListener() {
            @Override
            public void onClick(View v) {
                prefs.setStr(Prefs.K_ENGINE, "so");
                refreshEngine();
            }
        }));
        body.addView(engRow3);
        searxEt = fieldGroup(body, "SearXNG 地址（自建或局域网都行，如 http://127.0.0.1:8080）",
                prefs.str("searx_base", "http://127.0.0.1:8080"),
                InputType.TYPE_CLASS_TEXT | InputType.TYPE_TEXT_VARIATION_URI);
        body.addView(hint("SearXNG 走 /search?q=…&format=json，返回 struct 里的 title/url/content；"
                + "引擎选它时不必过 WebView，能直接并发请求。"));
        resultsEt = fieldGroup(body, "每次返回结果条数", String.valueOf(prefs.maxResults()),
                InputType.TYPE_CLASS_NUMBER);
        body.addView(hint("搜索走 App 内置浏览器内核，不需要任何 Key。"));

        body.addView(groupLabel("广告与垃圾拦截"));
        adRuleView = hint("当前规则：" + AdBlock.ruleStatus());
        body.addView(adRuleView);
        body.addView(button("同步公开规则（EasyList China / uBO / AdGuard）", new OnClickListener() {
            @Override
            public void onClick(View v) {
                host.syncAdRules();
            }
        }));
        body.addView(hint("规则来自公开仓库的订阅文本，只取域名屏蔽与站点修饰子集，"
                + "和内置规则同一套解析；下载失败会保留旧规则，不会把拦截能力清空。"));

        body.addView(groupLabel("代理（科学上网）"));
        proxyEt = fieldGroup(body, "代理地址（留空=直连）", prefs.str(Prefs.K_PROXY, ""),
                InputType.TYPE_CLASS_TEXT | InputType.TYPE_TEXT_VARIATION_URI);
        proxyView = hint(proxyHint());
        body.addView(proxyView);
        LinearLayout proxyRow = new LinearLayout(ctx);
        proxyRow.setOrientation(HORIZONTAL);
        proxyRow.addView(button("自动探测", new OnClickListener() {
            @Override
            public void onClick(View v) {
                proxyView.setText("正在探测本机代理口…");
                new Thread(new Runnable() {
                    public void run() {
                        final String hp = Util.detectProxy();
                        post(new Runnable() {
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
        proxyRow.addView(button("测试代理", new OnClickListener() {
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
                        post(new Runnable() {
                            public void run() {
                                proxyView.setText(o);
                            }
                        });
                    }
                }, "proxy-test").start();
            }
        }));
        body.addView(proxyRow);

        body.addView(groupLabel("网页净化"));
        purifyCb = check("拦截广告域名 + 清除页面广告位", prefs.purify());
        body.addView(purifyCb);
        purifyStrictCb = check("严格模式（浮层弹窗、推荐流广告、标着「广告/赞助」的搜索结果）",
                prefs.purifyStrict());
        body.addView(purifyStrictCb);
        body.addView(hint("进化规则：同一广告选择器在某站点命中 3 次后会自动写入该站点专属规则，"
                + "下次打开先注入；规则保存在 files/adblock_rules.txt。"));

        body.addView(groupLabel("检索策略（按机型调整）"));
        deviceInfo = hint("");
        body.addView(deviceInfo);
        LinearLayout tuneRow = new LinearLayout(ctx);
        tuneRow.setOrientation(HORIZONTAL);
        tuneRow.addView(button("按本机内存自动匹配", new OnClickListener() {
            @Override
            public void onClick(View v) {
                DeviceProfile p = new DeviceProfile(ctx);
                prefs.applyAutoTune(p);
                fillTuned(p);
                Toast.makeText(ctx, "已按本机 " + p.totalMb + " MB 内存匹配参数", Toast.LENGTH_LONG).show();
            }
        }));
        body.addView(tuneRow);
        roundsEt = fieldGroup(body, "最多检索轮数（≥1，按需填）", String.valueOf(prefs.researchRounds()),
                InputType.TYPE_CLASS_NUMBER);
        budgetEt = fieldGroup(body, "证据包字符预算（≥500，按需填）", String.valueOf(prefs.evidenceBudget()),
                InputType.TYPE_CLASS_NUMBER);
        segsEt = fieldGroup(body, "证据段数上限（≥1，按需填）", String.valueOf(prefs.evidenceSegments()),
                InputType.TYPE_CLASS_NUMBER);
        drillEt = fieldGroup(body, "摘要不足时下钻正文页数（0=不下钻）", String.valueOf(prefs.drillPages()),
                InputType.TYPE_CLASS_NUMBER);
        timeoutEt = fieldGroup(body, "单次搜索超时（毫秒，≥1000）", String.valueOf(prefs.searchTimeout()),
                InputType.TYPE_CLASS_NUMBER);
        firstPartyCb = check("优先限定一手站点（site:github.com 等）", prefs.firstPartyFirst());
        body.addView(firstPartyCb);
        autoTuneCb = check("仅首次启动按内存匹配（之后以手填值为准）", prefs.autoTune());
        body.addView(autoTuneCb);
        body.addView(hint("这些性能参数以你填的为准，保存后启动不会再被自动覆盖。"
                + "填得越大越吃内存、越慢；超过物理内存时，加载失败会直接报内存不足。"));

        body.addView(groupLabel("智能体"));
        stepsEt = fieldGroup(body, "最多工具调用步数", String.valueOf(prefs.maxSteps()),
                InputType.TYPE_CLASS_NUMBER);
        allowWriteCb = check("允许 AI 直接写入工作区文件（WRITE）", prefs.allowWrite());
        body.addView(allowWriteCb);
        body.addView(saveButton());
        return body;
    }

    // ---------------------------------------------------------------- 二级：音频与附件

    private LinearLayout buildAudioPage() {
        LinearLayout body = newBody();
        body.addView(groupLabel("语音转写（本地 whisper.cpp）"));
        asrCb = check("启用语音转写（🎤 录音 / 音频文件 → 文字）", prefs.asrOn());
        body.addView(asrCb);
        asrView = hint("未选择 whisper 模型");
        body.addView(asrView);
        LinearLayout asrRow = new LinearLayout(ctx);
        asrRow.setOrientation(HORIZONTAL);
        asrRow.addView(button("选择模型", new OnClickListener() {
            @Override
            public void onClick(View v) {
                host.pickAsrModel();
            }
        }));
        asrRow.addView(button("下载推荐", new OnClickListener() {
            @Override
            public void onClick(View v) {
                host.downloadAsrModel();
            }
        }));
        asrRow.addView(button("清除", new OnClickListener() {
            @Override
            public void onClick(View v) {
                prefs.setStr(Prefs.K_ASR_MODEL, "");
                refreshAudioInfo();
                Toast.makeText(ctx, "已清除语音模型", Toast.LENGTH_SHORT).show();
            }
        }));
        body.addView(asrRow);
        asrLangEt = fieldGroup(body, "识别语言（auto=自动 / zh / en / ja）",
                prefs.asrLang(), InputType.TYPE_CLASS_TEXT);
        body.addView(hint("ggml-small-q5_1（190MB，中英日多语）或 ggml-base-q5_1（60MB，更快但中文弱）。"
                + "全部离线运行，音频不出手机。"));

        body.addView(groupLabel("朗读（系统 TTS）"));
        ttsCb = check("朗读回答（用系统语音引擎，可离线）", prefs.ttsOn());
        body.addView(ttsCb);
        ttsRateEt = fieldGroup(body, "朗读语速（0.5–2.0）", String.valueOf(prefs.ttsRate()),
                InputType.TYPE_CLASS_NUMBER | InputType.TYPE_NUMBER_FLAG_DECIMAL);
        LinearLayout ttsRow = new LinearLayout(ctx);
        ttsRow.setOrientation(HORIZONTAL);
        ttsRow.addView(button("试听", new OnClickListener() {
            @Override
            public void onClick(View v) {
                host.ttsPreview();
            }
        }));
        body.addView(ttsRow);
        audioInfo = hint("朗读引擎状态：初始化中…");
        body.addView(audioInfo);

        body.addView(groupLabel("原生音频（直喂模型）"));
        audioNativeCb = check("音频直接喂给模型（需 Qwen2.5-Omni 类模型）", prefs.audioNative());
        body.addView(audioNativeCb);
        body.addView(hint("打开后音频不经过转写，原样交给模型音频编码器，能听语气和环境声。"
                + "要求主模型换 Qwen2.5-Omni-3B（约 2GB）+ 它的 mmproj（约 1.5GB），8G 可用会吃紧；"
                + "换 32G 机型就宽裕。关掉时只走 whisper 转文字，最稳。"));
        audioMpView = hint("音频投影器：未选择");
        body.addView(audioMpView);
        LinearLayout ampRow = new LinearLayout(ctx);
        ampRow.setOrientation(HORIZONTAL);
        ampRow.addView(button("选择投影器", new OnClickListener() {
            @Override
            public void onClick(View v) {
                host.pickAudioMmproj();
            }
        }));
        ampRow.addView(button("下载", new OnClickListener() {
            @Override
            public void onClick(View v) {
                host.downloadAudioMmproj();
            }
        }));
        ampRow.addView(button("清除", new OnClickListener() {
            @Override
            public void onClick(View v) {
                prefs.setStr(Prefs.K_AUDIO_MMPROJ, "");
                refreshAudioInfo();
                Toast.makeText(ctx, "已清除音频投影器", Toast.LENGTH_SHORT).show();
            }
        }));
        body.addView(ampRow);
        body.addView(button("下载 Omni 3B 主模型（约 2GB，会切换主模型）", new OnClickListener() {
            @Override
            public void onClick(View v) {
                host.downloadModel("https://modelscope.cn/api/v1/models/ggml-org/Qwen2.5-Omni-3B-GGUF/repo"
                        + "?Revision=master&FilePath=Qwen2.5-Omni-3B-Q4_K_M.gguf",
                        "Qwen2.5-Omni-3B-Q4_K_M.gguf");
            }
        }));

        body.addView(groupLabel("附件"));
        attachCb = check("允许把本地文件内容送进模型（📎 附件）", prefs.allowAttach());
        body.addView(attachCb);
        body.addView(hint("关掉后 📎 直接拒绝，适合借手机给别人时。图片、语音各有自己的开关，互不影响。"));
        body.addView(saveButton());
        return body;
    }

    // ---------------------------------------------------------------- 二级：运行环境

    private LinearLayout buildEnvPage() {
        LinearLayout body = newBody();
        body.addView(groupLabel("内置 Linux 沙箱"));
        final TextView envView = hint("python3 自带；node / gcc 缺的时候第一次运行对应代码会自动装。"
                + "也可以点下面的按钮手动检测与安装（走 Alpine 镜像，需联网）。");
        body.addView(envView);
        LinearLayout envRow = new LinearLayout(ctx);
        envRow.setOrientation(HORIZONTAL);
        envRow.addView(button("检测环境", new OnClickListener() {
            @Override
            public void onClick(View v) {
                envView.setText("检测中…");
                new Thread(new Runnable() {
                    public void run() {
                        final String line;
                        String tmp;
                        try {
                            Sandbox sb = new Sandbox(ctx);
                            tmp = sb.capabilityLine();
                        } catch (Throwable t) {
                            tmp = "检测失败：" + t;
                        }
                        line = tmp;
                        post(new Runnable() {
                            public void run() {
                                envView.setText(line);
                            }
                        });
                    }
                }, "env-check").start();
            }
        }));
        envRow.addView(button("装 Node", new OnClickListener() {
            @Override
            public void onClick(View v) {
                installEnv(envView, "nodejs");
            }
        }));
        envRow.addView(button("装 gcc", new OnClickListener() {
            @Override
            public void onClick(View v) {
                installEnv(envView, "gcc musl-dev");
            }
        }));
        body.addView(envRow);

        // ---------------- 完整发行底座（可选加装） ----------------
        body.addView(groupLabel("完整发行底座（可选）"));
        final TextView baseView = hint(baseLine());
        body.addView(baseView);
        body.addView(hint("精简底座随安装包自带，一直在。这里是另一套完整发行版：apt 里软件全，"
                + "很多按常规发行版编译的程序能直接跑。两套各占各的目录，装它、删它都不动精简底座。"
                + "首次要联网下 30 兆左右，支持断点续传；装好后可以随时切回来。"));

        LinearLayout baseRow1 = new LinearLayout(ctx);
        baseRow1.setOrientation(HORIZONTAL);
        baseRow1.addView(button("⬇ 下载并安装", new OnClickListener() {
            @Override
            public void onClick(View v) {
                installBase(baseView);
            }
        }));
        baseRow1.addView(button("⚡ 切到完整底座", new OnClickListener() {
            @Override
            public void onClick(View v) {
                if (!BaseRoot.installed(ctx)) {
                    baseView.setText("还没装完整底座，先点「下载并安装」。");
                    return;
                }
                prefs.setStr("sb_root", "ubuntu");
                baseView.setText(baseLine() + "\n已切到完整底座。下一次执行代码、装包都走它。");
            }
        }));
        body.addView(baseRow1);

        LinearLayout baseRow2 = new LinearLayout(ctx);
        baseRow2.setOrientation(HORIZONTAL);
        baseRow2.addView(button("↩ 切回精简版", new OnClickListener() {
            @Override
            public void onClick(View v) {
                prefs.setStr("sb_root", "alpine");
                baseView.setText(baseLine() + "\n已切回精简版。完整底座的文件还留着，随时可以再切回去。");
            }
        }));
        baseRow2.addView(button("🗑 删除完整底座", new OnClickListener() {
            @Override
            public void onClick(View v) {
                prefs.setStr("sb_root", "alpine");
                BaseRoot.remove(ctx);
                baseView.setText(baseLine() + "\n已删除完整底座，并切回精简版。");
            }
        }));
        body.addView(baseRow2);
        body.addView(button("⚙ 换下载地址（可填镜像）", new OnClickListener() {
            @Override
            public void onClick(View v) {
                final EditText et = new EditText(ctx);
                et.setHint("https://…/ubuntu-base-…-arm64.tar.gz");
                et.setTextColor(getResources().getColor(R.color.text));
                et.setHintTextColor(getResources().getColor(R.color.sub));
                et.setSingleLine(true);
                et.setText(prefs.str("sb_base_url", BaseRoot.URL_DEFAULT));
                new AlertDialog.Builder(ctx)
                        .setTitle("完整底座下载地址")
                        .setView(et)
                        .setPositiveButton("保存", new android.content.DialogInterface.OnClickListener() {
                            @Override
                            public void onClick(android.content.DialogInterface d, int w) {
                                String u = et.getText().toString().trim();
                                prefs.setStr("sb_base_url", u.length() == 0 ? BaseRoot.URL_DEFAULT : u);
                                baseView.setText(baseLine() + "\n地址已保存。");
                            }
                        })
                        .setNegativeButton("取消", null)
                        .show();
            }
        }));
        body.addView(button("🔍 实测当前底座能不能装东西", new OnClickListener() {
            @Override
            public void onClick(View v) {
                probeBase(baseView);
            }
        }));

        body.addView(groupLabel("网络诊断"));
        LinearLayout netRow = new LinearLayout(ctx);
        netRow.setOrientation(HORIZONTAL);
        netRow.addView(button("测本机网络（约 20 秒）", new OnClickListener() {
            @Override
            public void onClick(View v) {
                envView.setText("正在检测网络（约 20 秒）…");
                new Thread(new Runnable() {
                    public void run() {
                        final String out;
                        try {
                            out = NetDiag.run();
                        } catch (Throwable t) {
                            final String bad = "诊断失败：" + t;
                            post(new Runnable() {
                                public void run() {
                                    envView.setText(bad);
                                }
                            });
                            return;
                        }
                        post(new Runnable() {
                            public void run() {
                                envView.setText(Util.truncate(out, 900));
                            }
                        });
                    }
                }, "net-diag").start();
            }
        }));
        body.addView(netRow);
        body.addView(hint("手机上「抓页失败」常常不是 App 的错：预测 DNS 会把域名指到 198.18.x.x 假地址。"
                + "这里在 App 进程内逐个实测站点，失败时会写明是哪一层断了。"));

        body.addView(groupLabel("存储占用"));
        TextView store = hint("统计中…");
        body.addView(store);
        store.setText(storeLine());
        return body;
    }

    private String baseLine() {
        String now = "ubuntu".equals(new Sandbox(ctx).activeBase())
                ? "完整底座（Ubuntu）" : "精简版（Alpine）";
        return "完整底座：" + BaseRoot.state(ctx) + "\n当前生效：" + now;
    }

    /** 下载并安装完整底座：后台跑，进度直接刷在这行字上。 */
    private void installBase(final TextView out) {
        out.setText("开始下载…");
        new Thread(new Runnable() {
            public void run() {
                try {
                    BaseRoot.install(ctx, new BaseRoot.Progress() {
                        public void on(final String stage, final long done, final long total) {
                            post(new Runnable() {
                                public void run() {
                                    StringBuilder s = new StringBuilder(stage);
                                    if (done >= 0) {
                                        s.append(' ').append(BaseRoot.mb(done));
                                        if (total > 0) {
                                            s.append(" / ").append(BaseRoot.mb(total))
                                                    .append("（").append(done * 100 / total).append("%）");
                                        }
                                    }
                                    out.setText(s.toString());
                                }
                            });
                        }
                    }, prefs.str("sb_base_url", BaseRoot.URL_DEFAULT));
                    post(new Runnable() {
                        public void run() {
                            out.setText(baseLine() + "\n装好了。要用它，点上面的「切到完整底座」。");
                        }
                    });
                } catch (final Throwable t) {
                    post(new Runnable() {
                        public void run() {
                            out.setText("安装失败：" + (t.getMessage() == null ? t.toString() : t.getMessage())
                                    + "\n再点一次会从断点继续。");
                        }
                    });
                }
            }
        }, "base-install").start();
    }

    /** 真跑一条命令验证当前底座：能不能装包、能不能联网。 */
    private void probeBase(final TextView out) {
        out.setText("正在实测当前底座…");
        new Thread(new Runnable() {
            public void run() {
                final String r;
                try {
                    Sandbox sb = new Sandbox(ctx);
                    if (!sb.ensure()) {
                        r = "底座没起来：" + sb.state();
                    } else {
                        String[] x = sb.exec("cat /etc/os-release 2>/dev/null | head -3; echo '---'; "
                                + "command -v apt-get >/dev/null && echo 'apt 可用' || echo '没有 apt'; "
                                + "command -v apk >/dev/null && echo 'apk 可用' || echo '没有 apk'; "
                                + "echo '---'; "
                                + "if command -v curl >/dev/null; then curl -s -m 10 -o /dev/null -w '%{http_code}' http://ports.ubuntu.com/; "
                                + "else echo '没装 curl'; fi", 60000);
                        r = (x == null ? "无输出" : x[0]) + "\n退出码 " + (x == null ? "-" : x[1]);
                    }
                } catch (Throwable t) {
                    post(new Runnable() {
                        public void run() {
                            out.setText("实测出错：" + t);
                        }
                    });
                    return;
                }
                post(new Runnable() {
                    public void run() {
                        out.setText(Util.truncate(r, 900));
                    }
                });
            }
        }, "base-probe").start();
    }

    private String storeLine() {
        long models = dirSize(new File(ctx.getFilesDir(), "models"));
        long ws = dirSize(new File(ctx.getFilesDir(), "workspace"));
        long logs = 0;
        String[] names = {"debug_pipeline.txt", "debug_search.txt", "debug_evidence.txt",
                "debug_audio.txt", "debug_video.txt", "debug_http.txt", "debug_backup.txt",
                "debug_kb.txt", "debug_dedup.txt", "debug_ledger.txt", "debug_guard.txt",
                "debug_selfcheck.txt", "boot.txt", "crash.txt", "netdiag.txt"};
        for (String s : names) {
            File f = new File(ctx.getFilesDir(), s);
            if (f.exists()) logs += f.length();
        }
        return "模型 " + Util.humanSize(models) + " · 工作区 " + Util.humanSize(ws)
                + " · 日志 " + Util.humanSize(logs);
    }

    private static long dirSize(File d) {
        if (d == null || !d.exists()) return 0;
        File[] fs = d.listFiles();
        if (fs == null) return 0;
        long n = 0;
        for (File f : fs) n += f.isDirectory() ? dirSize(f) : f.length();
        return n;
    }

    // ---------------------------------------------------------------- 二级：日志

    private LinearLayout buildLogPage() {
        LinearLayout body = newBody();
        body.addView(groupLabel("研究流水线"));
        body.addView(hint("计划 → 检索 → 抓正文 → 重排 → 证据包 → 回答，每一步都写了时间戳，"
                + "在手机上直接看，不用连电脑。"));
        LinearLayout logRow1 = new LinearLayout(ctx);
        logRow1.setOrientation(HORIZONTAL);
        logRow1.addView(button("流水线", new OnClickListener() {
            @Override
            public void onClick(View v) {
                host.showLog("debug_pipeline.txt");
            }
        }));
        logRow1.addView(button("检索", new OnClickListener() {
            @Override
            public void onClick(View v) {
                host.showLog("debug_search.txt");
            }
        }));
        logRow1.addView(button("证据", new OnClickListener() {
            @Override
            public void onClick(View v) {
                host.showLog("debug_evidence.txt");
            }
        }));
        body.addView(logRow1);
        LinearLayout logRow2 = new LinearLayout(ctx);
        logRow2.setOrientation(HORIZONTAL);
        logRow2.addView(button("音频", new OnClickListener() {
            @Override
            public void onClick(View v) {
                host.showLog("debug_audio.txt");
            }
        }));
        logRow2.addView(button("崩溃记录", new OnClickListener() {
            @Override
            public void onClick(View v) {
                host.showLog("crash.txt");
            }
        }));
        logRow2.addView(button("网络自检", new OnClickListener() {
            @Override
            public void onClick(View v) {
                host.showLog("netdiag.txt");
            }
        }));
        body.addView(logRow2);
        LinearLayout logRow3 = new LinearLayout(ctx);
        logRow3.setOrientation(HORIZONTAL);
        logRow3.addView(button("去重记录", new OnClickListener() {
            @Override
            public void onClick(View v) {
                host.showLog("debug_dedup.txt");
            }
        }));
        logRow3.addView(button("API", new OnClickListener() {
            @Override
            public void onClick(View v) {
                host.showLog("debug_http.txt");
            }
        }));
        logRow3.addView(button("视频", new OnClickListener() {
            @Override
            public void onClick(View v) {
                host.showLog("debug_video.txt");
            }
        }));
        body.addView(logRow3);
        LinearLayout logRow4 = new LinearLayout(ctx);
        logRow4.setOrientation(HORIZONTAL);
        logRow4.addView(button("研究账本", new OnClickListener() {
            @Override
            public void onClick(View v) {
                host.showLog("debug_ledger.txt");
            }
        }));
        logRow4.addView(button("抓取拦截", new OnClickListener() {
            @Override
            public void onClick(View v) {
                host.showLog("debug_guard.txt");
            }
        }));
        body.addView(logRow4);
        LinearLayout logRow5 = new LinearLayout(ctx);
        logRow5.setOrientation(HORIZONTAL);
        logRow5.addView(button("广告规则", new OnClickListener() {
            @Override
            public void onClick(View v) {
                host.showLog("debug_adblock.txt");
            }
        }));
        logRow5.addView(button("启动耗时", new OnClickListener() {
            @Override
            public void onClick(View v) {
                host.showLog("boot.txt");
            }
        }));
        body.addView(logRow5);

        body.addView(groupLabel("本机自检（不需要模型）"));
        body.addView(hint("点一下就在手机上真跑：账本读写/预算复位、锚定分词、DDG 解包与可达性、"
                + "五个搜索引擎 + Hacker News / Stack Overflow 真发请求、回答引用与编造数字的校验。"
                + "结果同时写进 debug_selfcheck.txt。"));
        LinearLayout row5 = new LinearLayout(ctx);
        row5.setOrientation(HORIZONTAL);
        row5.addView(button("账本自检", new OnClickListener() {
            @Override
            public void onClick(View v) {
                runSelfCheck(1);
            }
        }));
        row5.addView(button("DDG 自检", new OnClickListener() {
            @Override
            public void onClick(View v) {
                runSelfCheck(2);
            }
        }));
        row5.addView(button("锚词自检", new OnClickListener() {
            @Override
            public void onClick(View v) {
                runSelfCheck(3);
            }
        }));
        body.addView(row5);
        LinearLayout row6 = new LinearLayout(ctx);
        row6.setOrientation(HORIZONTAL);
        row6.addView(button("搜索自检", new OnClickListener() {
            @Override
            public void onClick(View v) {
                runSelfCheck(4);
            }
        }));
        row6.addView(button("回答校验", new OnClickListener() {
            @Override
            public void onClick(View v) {
                runSelfCheck(5);
            }
        }));
        row6.addView(button("全部跑一遍", new OnClickListener() {
            @Override
            public void onClick(View v) {
                runSelfCheck(0);
            }
        }));
        body.addView(row6);
        selfCheckOut = hint("还没跑。");
        selfCheckOut.setTextSize(12f);
        body.addView(selfCheckOut);
        TextView dedupStat = hint(dedupStatLine());
        body.addView(dedupStat);
        body.addView(groupLabel("自检命令（直接发在对话里）"));
        body.addView(hint("vtest 视觉链路 · atest 音频链路 · netdiag 网络 · 直接问「日志」也能看到摘要。"
                + "日志只留最近 256K，超了自动滚动清理。"));
        body.addView(button("清空全部日志", new OnClickListener() {
            @Override
            public void onClick(View v) {
                confirm("清空全部日志？", "debug_*、crash、boot、netdiag 都会被删除，设置和对话不受影响。",
                        new Runnable() {
                            public void run() {
                                host.clearLogs();
                                rebuildInfo();
                            }
                        });
            }
        }));
        return body;
    }

    /** 把自检全文压成几行：只留各段小计、每个引擎一行、所有 FAIL。完整内容仍写日志文件。 */
    private static String compactSelfCheck(String full) {
        StringBuilder b = new StringBuilder();
        for (String ln : full.split("\n")) {
            String s = ln.trim();
            if (s.length() == 0) continue;
            if (s.startsWith("===")) {
                if (b.length() > 0) b.append('\n');
                b.append(s.replace("=", "").trim()).append('\n');
                continue;
            }
            if (s.startsWith("小计") || s.contains("FAIL ") || s.startsWith("PASS 至少")
                    || s.startsWith("PASS so360") || s.startsWith("PASS bing")
                    || s.startsWith("PASS ddg") || s.startsWith("PASS hn") || s.startsWith("PASS so")) {
                b.append(s).append('\n');
            }
        }
        return b.toString().trim();
    }

    /** 联网研究页的一键检测：真跑搜索源 + 报规则计数 + 跑引用校验，结果直接显示在本页。 */
    private void runWebCheck() {
        if (webCheckView == null) return;
        webCheckView.setText("检测中…（会真的发请求，不要退出）");
        new Thread(new Runnable() {
            @Override
            public void run() {
                String o;
                try {
                    o = compactSelfCheck(SelfCheck.all(ctx)) + "\n\n规则：" + AdBlock.ruleStatus()
                            + "\n完整明细在「日志与自检 → 全部跑一遍」和 files/debug_selfcheck.txt。";
                } catch (Throwable t) {
                    o = "检测失败：" + t;
                }
                final String out = o;
                post(new Runnable() {
                    @Override
                    public void run() {
                        if (webCheckView == null) return;
                        webCheckView.setText(out);
                        webCheckView.setTextColor(out.matches("(?s).*FAIL\\s*[1-9].*")
                                ? getResources().getColor(R.color.danger)
                                : getResources().getColor(R.color.ok));
                    }
                });
            }
        }).start();
    }

    /** 跑本机自检：后台线程执行，结果回填到日志页的 TextView。mode 0=全部 1=账本 2=DDG 3=锚词 4=搜索 5=校验 */
    private void runSelfCheck(final int mode) {
        if (selfCheckOut != null) selfCheckOut.setText("正在跑…（搜索/DDG 那几项可能要等超时）");
        final android.os.Handler h = new android.os.Handler(android.os.Looper.getMainLooper());
        new Thread(new Runnable() {
            @Override
            public void run() {
                String out;
                try {
                    switch (mode) {
                        case 1: out = SelfCheck.ledger(ctx); break;
                        case 2: out = SelfCheck.ddg(ctx); break;
                        case 3: out = SelfCheck.anchors(ctx); break;
                        case 4: out = SelfCheck.search(ctx); break;
                        case 5: out = SelfCheck.verify(ctx); break;
                        default: out = SelfCheck.all(ctx); break;
                    }
                } catch (Throwable t) {
                    out = "自检失败：" + t;
                }
                final String o = out;
                h.post(new Runnable() {
                    @Override
                    public void run() {
                        if (selfCheckOut != null) selfCheckOut.setText(o);
                    }
                });
            }
        }, "self-check").start();
    }

    /** 去重记录只数「最近 24 小时」，避免老日志把数字撑大。 */    private String dedupStatLine() {
        File f = new File(ctx.getFilesDir(), "debug_dedup.txt");
        if (!f.exists() || f.length() == 0) return "去重记录：还没有命中过重复提问。";
        java.text.SimpleDateFormat fmt = new java.text.SimpleDateFormat("MM-dd", java.util.Locale.CHINA);
        String today = fmt.format(new java.util.Date());
        String yest = fmt.format(new java.util.Date(System.currentTimeMillis() - 86400000L));
        int n = 0;
        try {
            java.io.BufferedReader r = new java.io.BufferedReader(
                    new java.io.InputStreamReader(new java.io.FileInputStream(f), "UTF-8"));
            String line;
            while ((line = r.readLine()) != null) {
                if (line.startsWith(today) || line.startsWith(yest)) n++;
            }
            r.close();
        } catch (Throwable ignored) {
        }
        return "去重记录：近 24h 命中 " + n + " 次（每次命中都会强制本轮重新核实）。";
    }

    // ---------------------------------------------------------------- 二级：数据与清理

    private LinearLayout buildCleanPage() {
        LinearLayout body = newBody();

        // 一键清空：最显眼的那个
        TextView wipe = new TextView(ctx);
        wipe.setText("🧹 一键清空历史信息");
        wipe.setTextSize(16f);
        wipe.setTypeface(Typeface.DEFAULT_BOLD);
        wipe.setGravity(Gravity.CENTER);
        wipe.setTextColor(0xFFFFFFFF);
        wipe.setPadding(0, Util.dp(ctx, 18), 0, Util.dp(ctx, 18));
        GradientDrawable wg = new GradientDrawable(GradientDrawable.Orientation.TL_BR,
                new int[]{0xFFF85149, 0xFFB3302A});
        wg.setCornerRadius(Util.dp(ctx, 22));
        wipe.setBackground(wg);
        LinearLayout.LayoutParams wlp = new LinearLayout.LayoutParams(
                LinearLayout.LayoutParams.MATCH_PARENT, LinearLayout.LayoutParams.WRAP_CONTENT);
        wlp.topMargin = Util.dp(ctx, 8);
        wlp.bottomMargin = Util.dp(ctx, 6);
        body.addView(wipe, wlp);
        wipe.setOnClickListener(new OnClickListener() {
            @Override
            public void onClick(View v) {
                confirm("清空全部历史信息？",
                        "对话记录（chat.json）、五路日志、研究证据、工作区里的代码文件都会被删除；\n"
                                + "模型文件（gguf / whisper）和所有设置保留。此操作不可撤销。",
                        new Runnable() {
                            public void run() {
                                host.factoryReset();
                                rebuildInfo();
                                refreshHub();
                                Toast.makeText(ctx, "已清空：对话 / 日志 / 工作区", Toast.LENGTH_LONG).show();
                            }
                        });
            }
        });
        body.addView(hint("如果你只想清一样，用下面的分项按钮；「一键」会把这三类一起清掉。"));

        body.addView(groupLabel("分项清理"));
        LinearLayout row1 = new LinearLayout(ctx);
        row1.setOrientation(HORIZONTAL);
        row1.addView(button("只清对话历史", new OnClickListener() {
            @Override
            public void onClick(View v) {
                confirm("清空对话历史？", "界面消息和 chat.json 会一起清掉，模型与设置不动。", new Runnable() {
                    public void run() {
                        host.clearChatHistory();
                        refreshHub();
                    }
                });
            }
        }));
        row1.addView(button("只清日志", new OnClickListener() {
            @Override
            public void onClick(View v) {
                confirm("清空全部日志？", "研究/检索/音频/崩溃日志都会删除。", new Runnable() {
                    public void run() {
                        host.clearLogs();
                        rebuildInfo();
                    }
                });
            }
        }));
        body.addView(row1);
        LinearLayout row2 = new LinearLayout(ctx);
        row2.setOrientation(HORIZONTAL);
        row2.addView(button("只清工作区文件", new OnClickListener() {
            @Override
            public void onClick(View v) {
                confirm("清空工作区？", "workspace 里你写过的代码文件会被删除（README 会自动重建）。",
                        new Runnable() {
                            public void run() {
                                host.clearWorkspace();
                                rebuildInfo();
                            }
                        });
            }
        }));
        body.addView(row2);

        body.addView(groupLabel("会话回收站"));
        final LinearLayout trashBox = new LinearLayout(ctx);
        trashBox.setOrientation(LinearLayout.VERTICAL);
        body.addView(trashBox);
        fillTrashBox(trashBox);

        body.addView(groupLabel("当前用量"));
        body.addView(hint(host == null ? "" : host.dataSummary() + "\n" + storeLine()));

        body.addView(groupLabel("说明"));
        body.addView(hint("清空不会动模型：gguf、whisper、投影器都在 files/models 里，"
                + "后续研究想复用旧证据，请在清空前先到「日志与自检」里复制需要的片段。"));
        return body;
    }

    /** 会话回收站：删除会话时自动留副本，这里可恢复或彻底删除。 */
    private void fillTrashBox(final LinearLayout box) {
        box.removeAllViews();
        final SessionStore store = new SessionStore(ctx);
        java.util.List<SessionStore.TrashItem> items = store.trashItems();
        if (items.isEmpty()) {
            box.addView(hint("回收站是空的。删除会话时会自动留一份副本（最多 20 条）。"));
            return;
        }
        java.text.SimpleDateFormat fmt =
                new java.text.SimpleDateFormat("MM-dd HH:mm", java.util.Locale.CHINA);
        for (final SessionStore.TrashItem it : items) {
            LinearLayout card = new LinearLayout(ctx);
            card.setOrientation(LinearLayout.VERTICAL);
            card.setPadding(Util.dp(ctx, 14), Util.dp(ctx, 12),
                    Util.dp(ctx, 14), Util.dp(ctx, 10));
            card.setBackground(roundFill(getResources().getColor(R.color.card), 18, false));
            LinearLayout.LayoutParams clp = new LinearLayout.LayoutParams(
                    LinearLayout.LayoutParams.MATCH_PARENT, LinearLayout.LayoutParams.WRAP_CONTENT);
            clp.topMargin = Util.dp(ctx, 6);
            card.setLayoutParams(clp);

            TextView title = new TextView(ctx);
            title.setText(it.title);
            title.setTextSize(13.5f);
            title.setTypeface(Typeface.DEFAULT_BOLD);
            title.setTextColor(getResources().getColor(R.color.text));
            card.addView(title);

            TextView meta = new TextView(ctx);
            meta.setText(it.count + " 条 · 删除于 " + fmt.format(new java.util.Date(it.ts)));
            meta.setTextSize(11.5f);
            meta.setTextColor(getResources().getColor(R.color.sub));
            meta.setPadding(0, Util.dp(ctx, 3), 0, Util.dp(ctx, 7));
            card.addView(meta);

            LinearLayout acts = new LinearLayout(ctx);
            acts.setOrientation(LinearLayout.HORIZONTAL);
            acts.addView(button("恢复", new OnClickListener() {
                @Override
                public void onClick(View v) {
                    String id = store.restoreTrash(it.file);
                    if (id == null) {
                        Toast.makeText(ctx, "恢复失败：文件可能已不存在", Toast.LENGTH_SHORT).show();
                    } else {
                        Toast.makeText(ctx, "已恢复到历史会话", Toast.LENGTH_SHORT).show();
                    }
                    fillTrashBox(box);
                }
            }));
            acts.addView(button("彻底删除", new OnClickListener() {
                @Override
                public void onClick(View v) {
                    confirm("彻底删除这条会话？", "「" + it.title + "」将从回收站永久删除，不可恢复。",
                            "彻底删除", new Runnable() {
                                public void run() {
                                    store.purgeTrash(it.file);
                                    fillTrashBox(box);
                                }
                            });
                }
            }));
            card.addView(acts);
            box.addView(card);
        }
        box.addView(button("清空回收站", new OnClickListener() {
            @Override
            public void onClick(View v) {
                confirm("清空回收站？", "回收站里 " + store.trashItems().size()
                        + " 条会话副本会被永久删除，不可恢复。", "清空回收站", new Runnable() {
                    public void run() {
                        int n = store.purgeAllTrash();
                        Toast.makeText(ctx, "已彻底删除 " + n + " 条", Toast.LENGTH_SHORT).show();
                        fillTrashBox(box);
                    }
                });
            }
        }));
    }

    // ---------------------------------------------------------------- 二级：子智能体 & 视频线

    private LinearLayout buildSubPage() {
        LinearLayout body = newBody();
        body.addView(groupLabel("子智能体池"));
        body.addView(hint("主模型常驻。子模型只在需要时按角色临时加载，跑完立即卸载；"
                + "能不能挂上去由「模型体积 + KV 估算 vs 当前可用内存」当场算，不写死档位。"));

        subCb = check("启用子智能体池", prefs.b("subagent_on", false));
        body.addView(subCb);

        subReaderEt = fieldGroup(body, "reader · 读网页/长材料（留空=未配置）",
                prefs.str("sub_reader_path", ""), InputType.TYPE_CLASS_TEXT);
        rolePickers(body, subReaderEt, "reader");
        subCoderEt = fieldGroup(body, "coder · 写码/改码",
                prefs.str("sub_coder_path", ""), InputType.TYPE_CLASS_TEXT);
        rolePickers(body, subCoderEt, "coder");
        subVisionEt = fieldGroup(body, "vision · 看视频帧/看图",
                prefs.str("sub_vision_path", ""), InputType.TYPE_CLASS_TEXT);
        rolePickers(body, subVisionEt, "vision");
        subPlannerEt = fieldGroup(body, "planner · 研究计划/汇总",
                prefs.str("sub_planner_path", ""), InputType.TYPE_CLASS_TEXT);
        rolePickers(body, subPlannerEt, "planner");
        subCtxEt = fieldGroup(body, "子模型上下文（token，越大越吃内存）",
                String.valueOf(prefs.i("sub_ctx", 2048)), InputType.TYPE_CLASS_NUMBER);

        DeviceProfile dp = new DeviceProfile(ctx);
        subMemHint = hint("当前可用 " + dp.availMb + " MB / 共 " + dp.totalMb + " MB · " + dp.cores + " 核。"
                + "按这个余量，能挂的子模型上限约 "
                + Math.max(0, dp.availMb - 500) + " MB（含 KV）。");
        body.addView(subMemHint);

        body.addView(groupLabel("视频线（本地）"));
        body.addView(hint("流程：读时长/分辨率 → 按时间轴抽帧 → 视觉模型逐帧描述 + 音轨 → whisper 转写。"
                + "全程不依赖 ffmpeg，不用联网。"));
        vidFramesEt = fieldGroup(body, "每次最多抽帧（0 = 按时长和可用内存自动）",
                String.valueOf(prefs.i("vid_frames", 0)), InputType.TYPE_CLASS_NUMBER);
        body.addView(hint("用法：对话里发「vid /sdcard/xxx.mp4」，或设置里跑一次自检。"
                + "结果同时写进 files/debug_video.txt，手机上可直接翻。"));

        body.addView(saveButton());
        return body;
    }

    /** 每个角色都给两条路：从 models 目录挑已有 gguf，或直接从系统文件选择器导入。 */
    private void rolePickers(LinearLayout body, final EditText et, final String role) {
        LinearLayout row = new LinearLayout(ctx);
        row.setOrientation(HORIZONTAL);
        row.setPadding(Util.dp(ctx, 4), Util.dp(ctx, 2), Util.dp(ctx, 4), Util.dp(ctx, 8));
        TextView a = pill("📁 models 里选", new OnClickListener() {
            @Override
            public void onClick(View v) {
                listModelsFor(et, role);
            }
        });
        TextView b = pill("📂 导入 gguf", new OnClickListener() {
            @Override
            public void onClick(View v) {
                host.pickSubModel(role);
            }
        });
        LinearLayout.LayoutParams lp = new LinearLayout.LayoutParams(
                0, LinearLayout.LayoutParams.WRAP_CONTENT, 1f);
        lp.rightMargin = Util.dp(ctx, 8);
        row.addView(a, lp);
        row.addView(b, new LinearLayout.LayoutParams(0, LinearLayout.LayoutParams.WRAP_CONTENT, 1f));
        body.addView(row);
    }

    private void listModelsFor(final EditText et, final String role) {
        final File dir = new File(ctx.getFilesDir(), "models");
        File[] fs = dir.listFiles();
        final java.util.List<File> list = new java.util.ArrayList<File>();
        if (fs != null) {
            for (File f : fs) {
                String n = f.getName().toLowerCase(java.util.Locale.US);
                // 角色只吃「语言/视觉主权重」：投影器、向量模型、whisper 都不是子智能体
                if (!f.isFile() || !n.endsWith(".gguf")) continue;
                if (n.contains("mmproj") || n.contains("embed") || n.contains("bge")
                        || n.contains("gte") || n.contains("m3e") || n.contains("text2vec")
                        || n.contains("whisper")) continue;
                list.add(f);
            }
        }
        java.util.Collections.sort(list, new java.util.Comparator<File>() {
            public int compare(File x, File y) {
                return x.getName().compareToIgnoreCase(y.getName());
            }
        });
        if (list.isEmpty()) {
            Toast.makeText(ctx, "models 目录里还没有 gguf，先用「导入 gguf」挑一个", Toast.LENGTH_LONG).show();
            return;
        }
        String[] items = new String[list.size()];
        for (int i = 0; i < list.size(); i++) {
            File f = list.get(i);
            items[i] = f.getName() + "  ·  " + Util.humanSize(f.length());
        }
        new AlertDialog.Builder(ctx)
                .setTitle("给 " + role + " 选模型")
                .setItems(items, new android.content.DialogInterface.OnClickListener() {
                    @Override
                    public void onClick(android.content.DialogInterface d, int which) {
                        String p = list.get(which).getAbsolutePath();
                        et.setText(p);
                        prefs.setStr("sub_" + role + "_path", p);
                        Toast.makeText(ctx, role + " 已设为 " + list.get(which).getName(), Toast.LENGTH_SHORT).show();
                    }
                })
                .setNegativeButton("取消", null)
                .show();
    }

    /** 导入完成后由 Activity 回填，用户能立刻看到新路径。 */
    public void setSubPath(String role, String path) {
        EditText et = "reader".equals(role) ? subReaderEt
                : "coder".equals(role) ? subCoderEt
                : "vision".equals(role) ? subVisionEt : subPlannerEt;
        if (et != null) et.setText(path);
    }

    // ---------------------------------------------------------------- 二级：本地 API

    private LinearLayout buildHttpPage() {
        LinearLayout body = newBody();
        body.addView(groupLabel("本地 API 服务"));
        body.addView(hint("把手机上的 GGUF 开成接口，别的程序（电脑、脚本、其他 App）就能直接调。"
                + "默认只监听 127.0.0.1；勾选下面的「允许局域网访问」后才对同网段开放，建议同时设访问令牌。"));
        httpCb = check("启用 API 服务", prefs.b("http_on", false));
        body.addView(httpCb);
        httpPortEt = fieldGroup(body, "端口（Ollama 默认 11434）",
                String.valueOf(prefs.i("http_port", 11434)), InputType.TYPE_CLASS_NUMBER);
        httpLanCb = check("允许局域网访问（0.0.0.0，同网段电脑可连）", prefs.b("http_lan", false));
        body.addView(httpLanCb);
        httpTokenEt = fieldGroup(body, "访问令牌（留空=不校验；开放局域网建议填）",
                prefs.str("http_token", ""), InputType.TYPE_CLASS_TEXT);
        body.addView(hint("带 token 时：请求头加 Authorization: Bearer <token>，或在 URL 后加 ?token=<token>。"));
        LinearLayout tokRow = new LinearLayout(ctx);
        tokRow.setOrientation(HORIZONTAL);
        tokRow.addView(button("生成随机令牌", new OnClickListener() {
            @Override
            public void onClick(View v) {
                byte[] b = new byte[12];
                new java.security.SecureRandom().nextBytes(b);
                StringBuilder sb = new StringBuilder();
                for (byte x : b) sb.append(String.format("%02x", x));
                if (httpTokenEt != null) httpTokenEt.setText(sb.toString());
                Toast.makeText(ctx, "已生成，记得点底部保存", Toast.LENGTH_SHORT).show();
            }
        }));
        tokRow.addView(button("复制令牌", new OnClickListener() {
            @Override
            public void onClick(View v) {
                String t = httpTokenEt == null ? "" : httpTokenEt.getText().toString().trim();
                if (t.length() == 0) {
                    Toast.makeText(ctx, "令牌是空的，先生成或填一个", Toast.LENGTH_SHORT).show();
                    return;
                }
                android.content.ClipboardManager cm =
                        (android.content.ClipboardManager) ctx.getSystemService(Context.CLIPBOARD_SERVICE);
                cm.setPrimaryClip(android.content.ClipData.newPlainText("api_token", t));
                Toast.makeText(ctx, "令牌已复制到剪贴板", Toast.LENGTH_SHORT).show();
            }
        }));
        body.addView(tokRow);
        httpStatusTv = hint("当前状态：读取中…");
        body.addView(httpStatusTv);

        body.addView(groupLabel("兼容的接口"));
        body.addView(hint("GET  /api/tags · /api/version · /v1/models\n"
                + "POST /api/chat · /api/generate\n"
                + "POST /v1/chat/completions（OpenAI 格式）\n"
                + "请求会复用同一份已加载模型；App 内正在对话时会返回 503，不会两个请求抢一块内存。"));
        body.addView(hint("电脑上验证：adb forward tcp:11434 tcp:11434，然后 curl http://127.0.0.1:11434/api/tags 。"
                + "日志在 files/debug_http.txt。"));

        body.addView(saveButton());
        return body;
    }

    /** Activity 启停服务后回填状态，让用户一眼看到「到底在不在跑」。 */
    public void setHttpStatus(String s) {
        if (httpStatusTv != null) httpStatusTv.setText("当前状态：" + s);
    }

    // ---------------------------------------------------------------- 二级：备份与恢复

    private LinearLayout buildBackupPage() {
        LinearLayout body = newBody();
        body.addView(groupLabel("备份内容"));
        body.addView(hint("配置（模型路径、上下文、线程、搜索与 API 开关等）+ 对话历史 + 模型清单（文件名与体积）。"
                + "模型权重太大，不会打进包里；换机后把 gguf 放回 files/models 即可。"));
        body.addView(groupLabel("导出"));
        LinearLayout r1 = new LinearLayout(ctx);
        r1.setOrientation(HORIZONTAL);
        r1.addView(button("⬆️ 导出备份 zip", new OnClickListener() {
            @Override
            public void onClick(View v) {
                host.exportBackup();
            }
        }));
        body.addView(r1);
        body.addView(hint("选保存位置（建议存到「下载」）。恢复时选同一个 zip。"));
        body.addView(groupLabel("恢复"));
        LinearLayout r2 = new LinearLayout(ctx);
        r2.setOrientation(HORIZONTAL);
        r2.addView(button("⬇️ 从 zip 恢复", new OnClickListener() {
            @Override
            public void onClick(View v) {
                host.importBackup();
            }
        }));
        body.addView(r2);
        body.addView(hint("恢复会覆盖当前配置与会话。写完配置后请完全退出 App 再打开，否则内存里的旧配置会盖回去。"));
        return body;
    }

    // ---------------------------------------------------------------- 二级：生成与媒体

    /**
     * 手机端出图：不搞本地扩散（那套要几 GB 模型和显卡，手机跑不动），
     * 走电脑版也有的在线通道。想换成自己的服务，把接口模板填进来即可。
     */
    private LinearLayout buildImagePage() {
        LinearLayout body = newBody();
        body.addView(groupLabel("工具开关"));
        renderToolCb = check("允许 AI 用内置浏览器渲染网页并截图（RENDER）", prefs.toolRenderOn());
        body.addView(renderToolCb);
        sayToolCb = check("允许 AI 生成语音文件（SAY）", prefs.toolSayOn());
        body.addView(sayToolCb);
        body.addView(hint("关掉之后这两条指令会被直接拒绝并说明原因，不会背着你执行。"
                + "改文件、搜索、移动、删除、文档取字、图片编辑这些文件类工具常开，不设开关。"));
        body.addView(groupLabel("出图"));
        imageCb = check("允许 AI 出图（对话里遇到「画一张…」会真的生成图片）",
                prefs.b("image_gen_on", true));
        body.addView(imageCb);
        body.addView(hint("生成结果保存在工作区。电脑版那条线这里都有：本地扩散引擎随安装包一起进，"
                + "模型自己放；在线通道留作备用。手机性能不设限——步数、线程、尺寸、超时全部按你填的来跑。"));
        body.addView(groupLabel("走哪条路"));
        imageEngineRg = new RadioGroup(ctx);
        imageEngineRg.setOrientation(RadioGroup.HORIZONTAL);
        String[] labels = {"自动（本地优先）", "只走本地", "只走在线"};
        String[] vals = {"auto", "local", "online"};
        String cur = prefs.str("image_engine", "auto");
        for (int i = 0; i < labels.length; i++) {
            RadioButton rb = new RadioButton(ctx);
            rb.setText(labels[i]);
            rb.setId(7300 + i);
            rb.setTag(vals[i]);
            rb.setTextSize(12.5f);
            rb.setChecked(vals[i].equals(cur));
            imageEngineRg.addView(rb);
        }
        body.addView(imageEngineRg);

        body.addView(groupLabel("本地扩散"));
        imageLocalModelEt = fieldGroup(body, "模型文件绝对路径（.safetensors / .ckpt / .gguf；留空则自动在 models 目录里找）",
                prefs.str("image_local_model", ""), InputType.TYPE_TEXT_VARIATION_URI);
        imageLocalVaeEt = fieldGroup(body, "外挂 VAE 路径（可留空，模型自带就够）",
                prefs.str("image_local_vae", ""), InputType.TYPE_TEXT_VARIATION_URI);
        imageLocalStepsEt = fieldGroup(body, "步数（按需填，不设上限）",
                String.valueOf(prefs.i("image_local_steps", 20)), InputType.TYPE_CLASS_NUMBER);
        imageLocalThreadsEt = fieldGroup(body, "线程数（0＝由引擎按机器自己定）",
                String.valueOf(prefs.i("image_local_threads", 0)), InputType.TYPE_CLASS_NUMBER);
        imageLocalSamplerEt = fieldGroup(body, "采样器（留空用引擎默认，例如 euler_a / dpm++2m）",
                prefs.str("image_local_sampler", "euler_a"), InputType.TYPE_CLASS_TEXT);
        imageLocalNegativeEt = fieldGroup(body, "负面提示词（可留空）",
                prefs.str("image_local_negative", ""), InputType.TYPE_CLASS_TEXT);
        imageLocalTimeoutEt = fieldGroup(body, "单张超时秒数（0＝不限，按机器慢慢跑）",
                String.valueOf(prefs.i("image_local_timeout", 0)), InputType.TYPE_CLASS_NUMBER);
        LinearLayout rl = new LinearLayout(ctx);
        rl.setOrientation(HORIZONTAL);
        rl.addView(button("🔍 检查本地引擎", new OnClickListener() {
            @Override
            public void onClick(View v) {
                checkLocal();
            }
        }));
        rl.addView(button("⬇ 把模型放进界面可见目录", new OnClickListener() {
            @Override
            public void onClick(View v) {
                Toast.makeText(ctx, "把模型放到：" + localModelDir(), Toast.LENGTH_LONG).show();
            }
        }));
        body.addView(rl);
        imageLocalState = hint("点上面的按钮查一下本地引擎在不在、模型认没认到。");
        body.addView(imageLocalState);

        body.addView(groupLabel("尺寸"));
        imageWEt = fieldGroup(body, "宽（本地按 64 对齐，在线 256–2048）",
                String.valueOf(prefs.i("image_w", 512)), InputType.TYPE_CLASS_NUMBER);
        imageHEt = fieldGroup(body, "高（同上）",
                String.valueOf(prefs.i("image_h", 512)), InputType.TYPE_CLASS_NUMBER);

        body.addView(groupLabel("在线接口（走在线时才用）"));
        body.addView(hint("留空用默认在线服务（免密，速度一般）。要换自己的服务，填一个带占位符的地址，"
                + "支持 {prompt} {width} {height} {seed} 四个占位符，例如：\n"
                + "https://你的服务/imagine?q={prompt}&w={width}&h={height}"));
        imageApiEt = fieldGroup(body, "接口模板（留空＝默认在线服务）",
                prefs.str("image_api_base", ""), InputType.TYPE_TEXT_VARIATION_URI);
        imageKeyEt = fieldGroup(body, "访问令牌（没有就留空）",
                prefs.str("image_api_key", ""), InputType.TYPE_CLASS_TEXT);

        body.addView(groupLabel("试一张"));
        LinearLayout r = new LinearLayout(ctx);
        r.setOrientation(HORIZONTAL);
        r.addView(button("🎨 生成测试图", new OnClickListener() {
            @Override
            public void onClick(View v) {
                runImageTest();
            }
        }));
        body.addView(r);
        imageTestOut = hint("还没试过。点上面的按钮会真的生成一张图，并告诉你存到哪、走的哪条路。");
        body.addView(imageTestOut);
        return body;
    }

    private String localModelDir() {
        File d = new File(ctx.getFilesDir(), "models");
        if (!d.exists()) d.mkdirs();
        return d.getAbsolutePath();
    }

    /** 查本地引擎：引擎在不在、模型认没认到，一次说清。 */
    private void checkLocal() {
        if (imageLocalState == null) return;
        saveAll();
        String why = ImageLocal.ready(prefs);
        if (why.length() == 0) {
            File bin = ImageLocal.binary();
            File m = ImageLocal.model(prefs);
            imageLocalState.setText("本地引擎就绪。引擎：" + (bin == null ? "?" : bin.getName())
                    + "；模型：" + (m == null ? "?" : m.getName() + "（" + Math.max(1, m.length() / 1048576) + " MB）"));
        } else {
            imageLocalState.setText("还不能跑本地：" + why + "\n模型可以放在：" + localModelDir());
        }
    }

    /** 现场出一张图：不是假装成功，失败会把接口原话贴出来。 */
    private void runImageTest() {
        if (imageTestBusy || imageTestOut == null) return;
        imageTestBusy = true;
        imageTestOut.setText("正在出图…（首次可能要十几秒）");
        saveAll();
        final Prefs p = prefs;
        new Thread(new Runnable() {
            @Override
            public void run() {
                Workspace w = new Workspace(ctx);
                final ImageGen.Result r = ImageGen.generate(w, p, "a small red apple on a white desk, soft light");
                imageTestOut.post(new Runnable() {
                    @Override
                    public void run() {
                        imageTestBusy = false;
                        if (r.ok) {
                            String via = "local".equals(r.via) ? "本地扩散引擎" : "在线通道";
                            imageTestOut.setText("出图成功（走的是" + via + "）：" + r.file + "（"
                                    + Math.max(1, r.bytes / 1024) + " KB），已存到工作区。"
                                    + (r.note.length() > 0 ? "\n" + r.note : ""));
                        } else {
                            imageTestOut.setText("出图失败：" + r.error);
                        }
                    }
                });
            }
        }, "image-test").start();
    }

    // ---------------------------------------------------------------- 二级：模型管理

    private LinearLayout modelListBox;
    private int modelListGen = 0;

    private TextView modelCheckTv;
    private volatile boolean modelCheckBusy = false;

    private void refreshModelCheck() {
        final TextView tv = modelCheckTv;
        if (tv == null) return;
        if (modelCheckBusy) return;
        modelCheckBusy = true;
        tv.setText("评估中…正在读取模型头和内存预算，稍等");
        final Prefs snapshot = prefs;
        new Thread(new Runnable() {
            @Override
            public void run() {
                String text;
                try {
                    ModelCheck.Result r = ModelCheck.assess(ctx, snapshot);
                    text = "【" + r.verdict + "】\n" + r.body + "\n建议：\n" + r.advice;
                } catch (Throwable t) {
                    text = "评估失败：" + t;
                }
                final String out = text;
                tv.post(new Runnable() {
                    @Override
                    public void run() {
                        tv.setText(out);
                        modelCheckBusy = false;
                    }
                });
            }
        }, "model-check").start();
    }

    private LinearLayout buildModelMgrPage() {
        LinearLayout body = newBody();
        body.addView(groupLabel("适配评估（当前主模型）"));
        body.addView(hint("不只看「能不能加载」，还看它是不是干这活的那类模型：视觉模型拿来写代码、"
                + "上下文开得比可用内存还大，都会在这里点出来。"));
        modelCheckTv = new TextView(ctx);
        modelCheckTv.setTextSize(12.5f);
        modelCheckTv.setTextColor(getResources().getColor(R.color.text));
        modelCheckTv.setLineSpacing(Util.dp(ctx, 3), 1f);
        modelCheckTv.setText("点「重新评估」读取模型头与内存预算；不会阻塞文件列表。");
        body.addView(modelCheckTv);
        body.addView(button("重新评估", new OnClickListener() {
            @Override
            public void onClick(View v) {
                refreshModelCheck();
            }
        }));

        body.addView(groupLabel("模型文件（files/models）"));
        body.addView(hint("这里能看到每个 gguf/bin 的体积和它当前的用途。设为主模型只改配置，不会立刻加载；"
                + "删除会先校验是否还被角色占用，被占用会同步解绑。"));
        LinearLayout mgrRow = new LinearLayout(ctx);
        mgrRow.setOrientation(HORIZONTAL);
        mgrRow.addView(button("📂 导入 gguf", new OnClickListener() {
            @Override
            public void onClick(View v) {
                host.pickGgufFile();
            }
        }));
        mgrRow.addView(button("🔄 刷新列表", new OnClickListener() {
            @Override
            public void onClick(View v) {
                rebuildModelList();
                Toast.makeText(ctx, "已刷新", Toast.LENGTH_SHORT).show();
            }
        }));
        body.addView(mgrRow);
        modelListBox = new LinearLayout(ctx);
        modelListBox.setOrientation(VERTICAL);
        body.addView(modelListBox);
        rebuildModelList();
        return body;
    }

    private String roleOf(String absPath) {
        StringBuilder sb = new StringBuilder();
        if (absPath.equals(prefs.modelPath())) sb.append("主模型 ");
        if (absPath.equals(prefs.str(Prefs.K_MMPROJ, ""))) sb.append("视觉投影器 ");
        if (absPath.equals(prefs.audioMmproj())) sb.append("音频投影器 ");
        if (absPath.equals(prefs.asrModel())) sb.append("语音转写 ");
        String[] roles = {"reader", "coder", "vision", "planner"};
        for (String r : roles) {
            if (absPath.equals(prefs.str("sub_" + r + "_path", ""))) sb.append("子·").append(r).append(' ');
        }
        return sb.length() == 0 ? "" : sb.toString().trim();
    }

    private void rebuildModelList() {
        if (modelListBox == null) return;
        final int gen = ++modelListGen;
        modelListBox.removeAllViews();
        modelListBox.addView(hint("正在后台读取模型目录…列表马上出来，不会卡住设置页。"));
        final File dir = new File(ctx.getFilesDir(), "models");
        new Thread(new Runnable() {
            @Override
            public void run() {
                java.util.List<File> files = new java.util.ArrayList<File>();
                File[] fs = dir.listFiles();
                if (fs != null) {
                    for (File f : fs) {
                        if (f == null || f.isDirectory()) continue;
                        files.add(f);
                        // 目录异常大时也不至于把界面拖死；只展示体积最大的前 100 个。
                        if (files.size() >= 100) break;
                    }
                }
                java.util.Collections.sort(files, new java.util.Comparator<File>() {
                    public int compare(File a, File b) {
                        return Long.compare(b.length(), a.length());
                    }
                });
                final java.util.List<File> found = files;
                modelListBox.post(new Runnable() {
                    @Override
                    public void run() {
                        if (gen != modelListGen || modelListBox == null) return;
                        modelListBox.removeAllViews();
                        if (found.isEmpty()) {
                            modelListBox.addView(hint("files/models 里还没有模型文件。去「模型与推理」导入，或把 gguf 复制进来。"));
                            return;
                        }
                        renderModelCards(found);
                    }
                });
            }
        }, "model-list-scan").start();
    }

    private void renderModelCards(java.util.List<File> files) {
        for (final File f : files) {
            LinearLayout card = new LinearLayout(ctx);
            card.setOrientation(VERTICAL);
            int p = Util.dp(ctx, 12);
            card.setPadding(p, p, p, p);
            card.setBackground(roundFill(getResources().getColor(R.color.card), 18, true));
            LinearLayout.LayoutParams lp = new LinearLayout.LayoutParams(
                    LinearLayout.LayoutParams.MATCH_PARENT, LinearLayout.LayoutParams.WRAP_CONTENT);
            lp.bottomMargin = Util.dp(ctx, 9);
            modelListBox.addView(card, lp);

            TextView name = new TextView(ctx);
            name.setText(f.getName());
            name.setTextSize(13.5f);
            name.setTypeface(Typeface.DEFAULT_BOLD);
            name.setTextColor(getResources().getColor(R.color.text));
            card.addView(name);

            String role = roleOf(f.getAbsolutePath());
            TextView meta = new TextView(ctx);
            meta.setText(Util.humanSize(f.length()) + (role.length() > 0 ? " · " + role : " · 未绑定"));
            meta.setTextSize(11f);
            meta.setTextColor(role.length() > 0 ? 0xFF9CC4FF : getResources().getColor(R.color.sub));
            meta.setPadding(0, Util.dp(ctx, 3), 0, Util.dp(ctx, 6));
            card.addView(meta);

            LinearLayout btns = new LinearLayout(ctx);
            btns.setOrientation(HORIZONTAL);
            btns.addView(button("设为主模型", new OnClickListener() {
                public void onClick(View v) {
                    String lower = f.getName().toLowerCase();
                    if (lower.startsWith("mmproj") || lower.endsWith(".bin")) {
                        Toast.makeText(ctx, "这是投影器/语音文件，不能当主模型", Toast.LENGTH_LONG).show();
                        return;
                    }
                    prefs.setStr(Prefs.K_MODEL_PATH, f.getAbsolutePath());
                    // 主模型换了，视觉投影器必须跟着换：文本模型取消视觉，视觉模型自动配同目录的 mmproj
                    boolean vision = lower.contains("vl") || lower.contains("vision")
                            || lower.contains("omni") || lower.contains("llava") || lower.contains("minicpm-v");
                    if (vision) {
                        String cur = prefs.str(Prefs.K_MMPROJ, "");
                        if (cur.length() == 0 || !new java.io.File(cur).exists()) {
                            java.io.File mm = firstMmproj();
                            if (mm != null) prefs.setStr(Prefs.K_MMPROJ, mm.getAbsolutePath());
                        }
                        prefs.setB(Prefs.K_VISION, true);
                    } else {
                        prefs.setStr(Prefs.K_MMPROJ, "");
                        prefs.setB(Prefs.K_VISION, false);
                    }
                    // 大模型 + 过大上下文会直接吃掉内存：按文件体积压一档，留给 KV/检索证据
                    int curCtx = prefs.i(Prefs.K_CTX, 4096);
                    long mb = f.length() / (1024 * 1024);
                    if (mb >= 3000 && curCtx > 8192) {
                        prefs.setI(Prefs.K_CTX, 8192);
                        Toast.makeText(ctx, "已把上下文压到 8192（" + mb + "MB 的模型留出 KV 空间）", Toast.LENGTH_LONG).show();
                    } else {
                        Toast.makeText(ctx, "已设为主模型：" + f.getName(), Toast.LENGTH_SHORT).show();
                    }
                    rebuildModelList();
                    refreshModelCheck();
                    if (host != null) host.unloadModel();
                }
            }));
            btns.addView(button("删除", new OnClickListener() {
                public void onClick(View v) {
                    new android.app.AlertDialog.Builder(ctx)
                            .setTitle("删除模型文件")
                            .setMessage(f.getName() + "\n" + Util.humanSize(f.length())
                                    + "\n\n删除后需要重新放回才能用，确定吗？")
                            .setNegativeButton("取消", null)
                            .setPositiveButton("删除", new android.content.DialogInterface.OnClickListener() {
                                public void onClick(android.content.DialogInterface d, int w) {
                                    unbind(f.getAbsolutePath());
                                    if (!f.delete()) {
                                        Toast.makeText(ctx, "删除失败（文件被占用？先卸载模型）", Toast.LENGTH_LONG).show();
                                    }
                                    rebuildModelList();
                                }
                            }).show();
                }
            }));
            card.addView(btns);
        }
    }

    /** 删除前把引用这个文件的所有配置清掉，避免启动时加载一个不存在的路径。 */
    private java.io.File firstMmproj() {
        java.io.File dir = new java.io.File(prefs.modelPath()).getParentFile();
        if (dir == null) return null;
        java.io.File[] fs = dir.listFiles();
        if (fs == null) return null;
        for (java.io.File f : fs) {
            if (f.getName().toLowerCase().startsWith("mmproj") && f.getName().endsWith(".gguf")) return f;
        }
        return null;
    }

    private void unbind(String absPath) {
        if (absPath.equals(prefs.modelPath())) prefs.setStr(Prefs.K_MODEL_PATH, "");
        if (absPath.equals(prefs.str(Prefs.K_MMPROJ, ""))) prefs.setStr(Prefs.K_MMPROJ, "");
        if (absPath.equals(prefs.audioMmproj())) prefs.setStr(Prefs.K_AUDIO_MMPROJ, "");
        if (absPath.equals(prefs.asrModel())) prefs.setStr(Prefs.K_ASR_MODEL, "");
        String[] roles = {"reader", "coder", "vision", "planner"};
        for (String r : roles) {
            String k = "sub_" + r + "_path";
            if (absPath.equals(prefs.str(k, ""))) prefs.setStr(k, "");
        }
    }

    /** 模型文件有增删后刷新列表（导入 gguf 完成时由 Activity 调用）。 */
    public void refreshModels() {
        rebuildModelList();
    }

    // ---------------------------------------------------------------- 二级：知识库（RAG）

    private LinearLayout buildKbPage() {
        LinearLayout body = newBody();

        LinearLayout hero = new LinearLayout(ctx);
        hero.setOrientation(VERTICAL);
        int hp = Util.dp(ctx, 16);
        hero.setPadding(hp, hp, hp, hp);
        GradientDrawable hg = new GradientDrawable(GradientDrawable.Orientation.TL_BR,
                new int[]{0xFF1E3B2E, getResources().getColor(R.color.card)});
        hg.setCornerRadius(Util.dp(ctx, 22));
        hg.setStroke(Util.dp(ctx, 1), 0x333FB950);
        hero.setBackground(hg);
        LinearLayout.LayoutParams hlp = new LinearLayout.LayoutParams(
                LinearLayout.LayoutParams.MATCH_PARENT, LinearLayout.LayoutParams.WRAP_CONTENT);
        hlp.topMargin = Util.dp(ctx, 8);
        body.addView(hero, hlp);

        TextView t = new TextView(ctx);
        t.setText("本地知识库");
        t.setTextSize(17f);
        t.setTypeface(Typeface.DEFAULT_BOLD);
        t.setTextColor(getResources().getColor(R.color.text));
        hero.addView(t);
        TextView s = new TextView(ctx);
        s.setText("把工作区和 files/docs 里的文档切段、算 bge 向量、存本地；提问时按语义相似度自动取最相关的几段，"
                + "答案里用 [K1] 标注出处。不联网、不上传。");
        s.setTextSize(11.5f);
        s.setTextColor(getResources().getColor(R.color.sub));
        s.setPadding(0, Util.dp(ctx, 6), 0, 0);
        hero.addView(s);

        body.addView(groupLabel("开关"));
        kbCb = check("提问时自动检索知识库", prefs.b("kb_on", true));
        body.addView(kbCb);
        kbTopEt = fieldGroup(body, "每次最多取几段（1–8）", String.valueOf(prefs.i("kb_top", 4)),
                InputType.TYPE_CLASS_NUMBER);

        body.addView(groupLabel("索引"));
        kbInfo = hint(KnowledgeBase.summary(ctx));
        body.addView(kbInfo);
        LinearLayout r1 = new LinearLayout(ctx);
        r1.setOrientation(HORIZONTAL);
        r1.addView(button("重建索引", new OnClickListener() {
            @Override
            public void onClick(View v) {
                kbInfo.setText("正在切段 + 算向量…");
                new Thread(new Runnable() {
                    public void run() {
                        final KnowledgeBase.Result r = KnowledgeBase.build(ctx, new KnowledgeBase.Progress() {
                            public void onStep(final String name, final int chunks, final int segs) {
                                post(new Runnable() {
                                    public void run() {
                                        kbInfo.setText("已处理 " + name + " · 段 " + segs + " / 入索引 " + chunks);
                                    }
                                });
                            }
                        });
                        post(new Runnable() {
                            public void run() {
                                kbInfo.setText(r.msg);
                                Toast.makeText(ctx, r.ok ? "索引已更新" : r.msg, Toast.LENGTH_LONG).show();
                                refreshHub();
                            }
                        });
                    }
                }, "kb-index").start();
            }
        }));
        r1.addView(button("导入文档", new OnClickListener() {
            @Override
            public void onClick(View v) {
                host.pickDocs();
            }
        }));
        body.addView(r1);

        body.addView(groupLabel("检索测试"));
        final EditText qt = new EditText(ctx);
        qt.setHint("输入一句话，看能命中哪几段…");
        qt.setTextColor(getResources().getColor(R.color.text));
        qt.setHintTextColor(getResources().getColor(R.color.sub));
        qt.setTextSize(13f);
        qt.setBackground(roundFill(getResources().getColor(R.color.card), 14, false));
        qt.setPadding(Util.dp(ctx, 12), Util.dp(ctx, 8), Util.dp(ctx, 12), Util.dp(ctx, 8));
        body.addView(qt);
        final TextView out = hint("");
        body.addView(button("检索", new OnClickListener() {
            @Override
            public void onClick(View v) {
                final String q = qt.getText().toString().trim();
                if (q.length() == 0) {
                    out.setText("先输入一句话");
                    return;
                }
                out.setText("检索中…");
                new Thread(new Runnable() {
                    public void run() {
                        final java.util.List<KnowledgeBase.Chunk> hits =
                                KnowledgeBase.search(ctx, q, 6, 0.25);
                        final String txt;
                        if (hits.isEmpty()) {
                            txt = "没有命中（索引 " + KnowledgeBase.count(ctx)
                                    + " 段）。可能向量模型没就绪，或这句话和文档差太远。";
                        } else {
                            StringBuilder sb = new StringBuilder();
                            for (KnowledgeBase.Chunk ch : hits) {
                                sb.append("K").append(ch.id).append(" 《").append(ch.src).append("》 ")
                                        .append(String.format(java.util.Locale.US, "%.2f", ch.score))
                                        .append("\n").append(Util.truncate(ch.text, 180)).append("\n\n");
                            }
                            txt = sb.toString().trim();
                        }
                        post(new Runnable() {
                            public void run() {
                                out.setText(txt);
                            }
                        });
                    }
                }, "kb-test").start();
            }
        }));
        body.addView(out);

        body.addView(groupLabel("说明"));
        body.addView(hint("· 索引文件 kb.bin 存在 App 私有目录，删 App 会一起没；\n"
                + "· 支援 .md/.txt/.py/.java/.kt/.js/.json/.html/.csv 等文本，单文件上限 1.5MB；\n"
                + "· 没有 bge 向量模型时索引没法建——去「模型与推理」把 bge-small 的 gguf 放进 models 目录。"));
        body.addView(saveButton());
        return body;
    }

    // ---------------------------------------------------------------- 二级：关于

    private LinearLayout buildAboutPage() {
        LinearLayout body = newBody();
        body.addView(groupLabel("AI 码匠"));
        body.addView(hint("本地 GGUF 模型 + 内置 Linux 沙箱 + 联网研究（带引用）+ 音频三合。"
                + "全部推理在手机上完成，联网只在你发起的检索时发生。"));
        body.addView(groupLabel("运行信息"));
        engineInfo = hint("");
        body.addView(engineInfo);
        body.addView(groupLabel("设备"));
        deviceInfo = hint("");
        body.addView(deviceInfo);
        body.addView(groupLabel("快捷入口"));
        LinearLayout row = new LinearLayout(ctx);
        row.setOrientation(HORIZONTAL);
        row.addView(button("日志与自检", new OnClickListener() {
            @Override
            public void onClick(View v) {
                open(5);
            }
        }));
        row.addView(button("数据与清理", new OnClickListener() {
            @Override
            public void onClick(View v) {
                open(6);
            }
        }));
        body.addView(row);
        return body;
    }

    // ---------------------------------------------------------------- 状态刷新

    public void rebuildInfo() {
        if (engineInfo != null) {
            StringBuilder sb = new StringBuilder();
            sb.append("原生推理库：").append(LlmEngine.NATIVE_OK ? "已加载" : "未加载（CPU 架构不支持）").append("\n");
            sb.append("可用内存上限：").append(Util.humanSize(Runtime.getRuntime().maxMemory())).append("\n");
            sb.append("CPU 核心：").append(Runtime.getRuntime().availableProcessors()).append("\n");
            sb.append("工作区：").append(new Workspace(ctx).dir().getAbsolutePath());
            engineInfo.setText(sb.toString());
        }
        if (deviceInfo != null) {
            DeviceProfile p = new DeviceProfile(ctx);
            deviceInfo.setText(p.deviceLine() + "\n" + p.summary());
        }
        if (modelPathView != null) {
            String mp = prefs.modelPath();
            if (mp == null || mp.length() == 0) {
                modelPathView.setText("未选择模型");
            } else {
                File f = new File(mp);
                modelPathView.setText(f.getName() + " · " + (f.exists() ? Util.humanSize(f.length()) : "文件不存在"));
            }
        }
        refreshMmproj();
        refreshAudioInfo();
        if (visionCb != null) visionCb.setChecked(prefs.visionOn());
        if (curPage == 0) refreshHub();
    }

    /** 视觉投影器状态：路径、体积、是否和主模型同目录，都摆出来，省得加载失败还得猜。 */
    public void refreshMmproj() {
        if (mmprojView == null) return;
        // 视觉关着的时候只读不写：不能因为打开这一页就顺手把某个 mmproj 绑上，
        // 否则主模型换成文本模型后，设置里会一直挂着一个用不到（甚至系列不匹配）的投影器。
        if (!prefs.visionOn()) {
            String cur = prefs.str(Prefs.K_MMPROJ, "");
            if (cur.length() == 0) {
                mmprojView.setText("未绑定 · 视觉理解关着，不会加载投影器（需要看图时再勾选并选择 mmproj）");
            } else {
                File f = new File(cur);
                mmprojView.setText(f.getName() + " · " + (f.exists() ? Util.humanSize(f.length()) : "文件不存在")
                        + " · 已选择但视觉关着，不占用内存");
            }
            return;
        }
        String mp = prefs.mmprojPathAuto();
        if (mp == null || mp.length() == 0) {
            mmprojView.setText("没找到可用的 mmproj（models 目录里没有名字带 mmproj 且文件头是真 GGUF 的文件）");
            return;
        }
        File f = new File(mp);
        mmprojView.setText(f.getName() + " · "
                + (f.exists() ? Util.humanSize(f.length()) : "文件不存在（可能被清理了，请重新选择）"));
    }

    /** 音频区状态：语音模型文件、whisper 版本、朗读引擎，三样都摆出来。 */
    public void refreshAudioInfo() {
        try {
            if (asrView != null) {
                String ap = prefs.asrModelAuto();
                if (ap == null || ap.length() == 0) {
                    asrView.setText("没找到 whisper 模型：把 ggml-*.bin 放进 models 目录，或点上面的按钮选一个");
                } else {
                    File f = new File(ap);
                    asrView.setText(f.getName() + " · "
                            + (f.exists() ? Util.humanSize(f.length()) : "文件不存在")
                            + " · 语言 " + prefs.asrLang());
                }
            }
            if (audioInfo != null) {
                String v;
                try {
                    v = "whisper.cpp " + WhisperEngine.version() + " · UI 线程 " + prefs.i(Prefs.K_THREADS, 4);
                } catch (Throwable t) {
                    v = "whisper 原生库未加载（" + t.getMessage() + "）";
                }
                audioInfo.setText(v + "\n朗读引擎：" + (ttsInfo.length() == 0 ? "初始化中…" : ttsInfo));
                if (audioMpView != null) {
                    String amp = prefs.audioMmproj();
                    audioMpView.setText(amp.length() == 0
                            ? "音频投影器：未选择（原生音频要 Omni 配套 mmproj，不能和视觉投影器混用）"
                            : "音频投影器：" + new File(amp).getName() + " · "
                            + Util.humanSize(new File(amp).length())
                            + (new File(amp).exists() ? "" : "（文件不见了）"));
                }
                if (audioNativeCb != null) audioNativeCb.setChecked(prefs.audioNative());
            }
            if (asrCb != null) asrCb.setChecked(prefs.asrOn());
            if (ttsCb != null) ttsCb.setChecked(prefs.ttsOn());
        } catch (Throwable ignored) {
        }
    }

    public void refreshEngine() {
        if (engineView != null) engineView.setText("当前引擎：" + engineLabel(prefs.engineName()));
    }

    /** 导入文档 / 建完索引后回填空闲状态。 */
    public void refreshKb() {
        if (kbInfo != null) kbInfo.setText(KnowledgeBase.summary(ctx));
        refreshHub();
    }

    /** MainActivity 拿到系统 TTS 就绪信息后回填，设置页就能显示"能不能念、用的哪个引擎"。 */
    public void setTtsInfo(String info) {
        ttsInfo = info == null ? "" : info;
        refreshAudioInfo();
    }

    private static String engineLabel(String k) {
        if ("baidu".equals(k)) return "百度";
        if ("ddg".equals(k)) return "DuckDuckGo Lite";
        if ("sogou".equals(k)) return "搜狗";
        if ("so360".equals(k)) return "360 搜索";
        if ("hn".equals(k)) return "Hacker News（公开 API）";
        if ("so".equals(k)) return "Stack Overflow（公开 API）";
        if ("github".equals(k)) return "GitHub 仓库（官方 API）";
        if ("searx".equals(k)) return "SearXNG";
        return "Bing";
    }

    private void syncMode() {
        boolean local = prefs.isLocal();
        if (modeLocal != null) stylePill(modeLocal, local);
        if (modeRemote != null) stylePill(modeRemote, !local);
    }

    private void stylePill(TextView tv, boolean on) {
        tv.setBackground(roundFill(getResources().getColor(on ? R.color.accent : R.color.card), 18, true));
        tv.setTextColor(getResources().getColor(on ? R.color.bg : R.color.sub));
    }

    /** KV 缓存占用（MB）：模型结构已知时按真实层数/头数算，未知才回退经验值。 */
    private int kvMb(int nCtx) {
        if (ModelProfile.known) return ModelProfile.kvMbAt(nCtx);
        long bytesPerToken = (long) 2 * 36 * 8 * 128 * 34 / 32;   // 未知模型时的经验值
        return (int) (bytesPerToken * (long) nCtx / (1024L * 1024L));
    }

    // ---------------------------------------------------------------- 小控件

    /** 大圆角填充 + 可选水波纹（Material 的「按下有反应」就靠这一层）。 */
    private android.graphics.drawable.Drawable roundFill(int color, int radiusDp, boolean ripple) {
        GradientDrawable g = new GradientDrawable();
        g.setColor(color);
        g.setCornerRadius(Util.dp(ctx, radiusDp));
        if (!ripple) return g;
        return new RippleDrawable(ColorStateList.valueOf(0x33FFFFFF), g, null);
    }

    private TextView pill(String label, OnClickListener l) {
        TextView tv = new TextView(ctx);
        tv.setText(label);
        tv.setTextSize(13f);
        tv.setTypeface(Typeface.DEFAULT_BOLD);
        tv.setGravity(Gravity.CENTER);
        tv.setPadding(Util.dp(ctx, 18), Util.dp(ctx, 10), Util.dp(ctx, 18), Util.dp(ctx, 10));
        tv.setOnClickListener(l);
        LinearLayout.LayoutParams lp = new LinearLayout.LayoutParams(
                LinearLayout.LayoutParams.WRAP_CONTENT, LinearLayout.LayoutParams.WRAP_CONTENT);
        lp.rightMargin = Util.dp(ctx, 8);
        tv.setLayoutParams(lp);
        return tv;
    }

    /** 后台装包，装完顺手刷新能力行，避免界面卡在“安装中”没人管。 */
    private void installEnv(final TextView view, final String pkgs) {
        view.setText("正在安装 " + pkgs + " …（首次几十秒，走国内镜像）");
        new Thread(new Runnable() {
            public void run() {
                final String line;
                String tmp;
                try {
                    Sandbox sb = new Sandbox(ctx);
                    boolean ok = sb.install(pkgs);
                    tmp = (ok ? "✅ 已安装 " + pkgs + "。当前：" : "❌ 安装失败（检查网络后重试）。当前：")
                            + sb.capabilityLine();
                } catch (Throwable t) {
                    tmp = "安装异常：" + t;
                }
                line = tmp;
                post(new Runnable() {
                    public void run() {
                        view.setText(line);
                        Toast.makeText(ctx, line.startsWith("✅") ? "安装完成" : "安装失败",
                                Toast.LENGTH_SHORT).show();
                    }
                });
            }
        }, "env-install").start();
    }

    private TextView button(String label, OnClickListener l) {
        TextView tv = new TextView(ctx);
        tv.setText(label);
        tv.setTextSize(12.5f);
        tv.setTextColor(getResources().getColor(R.color.accent));
        tv.setPadding(Util.dp(ctx, 12), Util.dp(ctx, 9), Util.dp(ctx, 12), Util.dp(ctx, 9));
        tv.setBackground(roundFill(getResources().getColor(R.color.card), 14, true));
        tv.setOnClickListener(l);
        LinearLayout.LayoutParams lp = new LinearLayout.LayoutParams(
                LinearLayout.LayoutParams.WRAP_CONTENT, LinearLayout.LayoutParams.WRAP_CONTENT);
        lp.rightMargin = Util.dp(ctx, 6);
        tv.setLayoutParams(lp);
        return tv;
    }

    private CheckBox check(String label, boolean on) {
        CheckBox cb = new CheckBox(ctx);
        cb.setText(label);
        cb.setTextColor(getResources().getColor(R.color.text));
        cb.setTextSize(13.5f);
        cb.setChecked(on);
        cb.setPadding(0, Util.dp(ctx, 2), 0, Util.dp(ctx, 2));
        return cb;
    }

    /** 分组小标题：小字号 + 加字距，Material 3 里靠这个拉开层级，不用大标题堆。 */
    private TextView groupLabel(String s) {
        TextView tv = new TextView(ctx);
        tv.setText(s);
        tv.setTextColor(getResources().getColor(R.color.sub));
        tv.setTextSize(11.5f);
        tv.setTypeface(Typeface.DEFAULT_BOLD);
        tv.setLetterSpacing(0.12f);
        tv.setPadding(Util.dp(ctx, 4), Util.dp(ctx, 16), 0, Util.dp(ctx, 6));
        return tv;
    }

    private TextView hint(String s) {
        TextView tv = new TextView(ctx);
        tv.setText(s);
        tv.setTextColor(getResources().getColor(R.color.sub));
        tv.setTextSize(11.5f);
        tv.setLineSpacing(Util.dp(ctx, 2), 1f);
        tv.setPadding(Util.dp(ctx, 4), Util.dp(ctx, 4), Util.dp(ctx, 4), Util.dp(ctx, 4));
        return tv;
    }

    private TextView saveButton() {
        TextView save = new TextView(ctx);
        save.setText("保存本页设置");
        save.setGravity(Gravity.CENTER);
        save.setTextColor(0xFFFFFFFF);
        save.setTypeface(Typeface.DEFAULT_BOLD);
        save.setTextSize(14f);
        save.setPadding(0, Util.dp(ctx, 13), 0, Util.dp(ctx, 13));
        save.setBackground(roundFill(getResources().getColor(R.color.accent), 20, true));
        LinearLayout.LayoutParams slp = new LinearLayout.LayoutParams(
                LinearLayout.LayoutParams.MATCH_PARENT, LinearLayout.LayoutParams.WRAP_CONTENT);
        slp.topMargin = Util.dp(ctx, 20);
        save.setLayoutParams(slp);
        save.setOnClickListener(new OnClickListener() {
            @Override
            public void onClick(View v) {
                saveAll();
                open(0);
            }
        });
        return save;
    }

    /** 破坏性操作一律二次确认，文案写明「删什么、留什么」。 */
    private void confirm(String title, String msg, final Runnable ok) {
        confirm(title, msg, "确认清空", ok);
    }

    private void confirm(String title, String msg, String positive, final Runnable ok) {
        new AlertDialog.Builder(ctx)
                .setTitle(title)
                .setMessage(msg)
                .setPositiveButton(positive, new android.content.DialogInterface.OnClickListener() {
                    @Override
                    public void onClick(android.content.DialogInterface d, int w) {
                        ok.run();
                    }
                })
                .setNegativeButton("取消", null)
                .show();
    }

    /** 代理状态一句话说明：没配就是直连，配了就看能不能真拿到字节。 */
    private String proxyHint() {
        String hp = prefs.str(Prefs.K_PROXY, "");
        if (hp == null || hp.trim().length() == 0) {
            return "当前：直连（不走代理）。若手机开着 Clash 但只代了别的 App，这里填 127.0.0.1:7890 就能让本 App 也走代理。";
        }
        return "当前：走代理 " + hp.trim() + "（App 内所有抓页/搜索都经它；网页搜索那一路若失败会自动回落直连）";
    }

    private EditText fieldGroup(LinearLayout parent, String label, String value, int inputType) {
        LinearLayout box = new LinearLayout(ctx);
        box.setOrientation(VERTICAL);
        box.setPadding(Util.dp(ctx, 4), Util.dp(ctx, 6), Util.dp(ctx, 4), Util.dp(ctx, 2));
        TextView tv = new TextView(ctx);
        tv.setText(label);
        tv.setTextColor(getResources().getColor(R.color.sub));
        tv.setTextSize(11.5f);
        box.addView(tv);
        EditText et = new EditText(ctx);
        et.setText(value);
        et.setTextColor(getResources().getColor(R.color.text));
        et.setTextSize(13f);
        et.setInputType(inputType);
        et.setSingleLine(inputType != (InputType.TYPE_CLASS_TEXT | InputType.TYPE_TEXT_FLAG_MULTI_LINE));
        et.setBackground(roundFill(getResources().getColor(R.color.card), 14, false));
        et.setPadding(Util.dp(ctx, 12), Util.dp(ctx, 8), Util.dp(ctx, 12), Util.dp(ctx, 8));
        box.addView(et);
        parent.addView(box);
        return et;
    }

    private void saveAll() {
        // 懒加载：没建过的页取不到输入框，此时必须沿用已存值，不能写死默认值把调好的参数冲掉
        prefs.setI(Prefs.K_CTX, Math.max(512, parseInt(ctxEt, prefs.i(Prefs.K_CTX, 16384))));
        prefs.setI(Prefs.K_THREADS, Math.max(1, parseInt(threadsEt, prefs.i(Prefs.K_THREADS, 4))));
        prefs.setF(Prefs.K_TEMP, parseFloat(tempEt, prefs.f(Prefs.K_TEMP, 0.7f)));
        prefs.setF(Prefs.K_TOPP, parseFloat(topPEt, prefs.f(Prefs.K_TOPP, 0.9f)));
        prefs.setF(Prefs.K_REPEAT, parseFloat(repeatEt, prefs.f(Prefs.K_REPEAT, 1.1f)));
        prefs.setI(Prefs.K_MAXTOK, Math.max(1, parseInt(maxTokEt, prefs.i(Prefs.K_MAXTOK, 768))));
        // 生成超时只认用户填的值：0 = 不限制，不在保存时偷偷加回上限。
        prefs.setI(Prefs.K_GEN_TIMEOUT, Math.max(0, parseInt(genTimeoutEt, prefs.i(Prefs.K_GEN_TIMEOUT, 0))));
        prefs.setStr(Prefs.K_BASE, editStr(baseEt, prefs.str(Prefs.K_BASE, "")));
        prefs.setStr(Prefs.K_KEY, editStr(keyEt, prefs.str(Prefs.K_KEY, "")));
        prefs.setStr(Prefs.K_RMODEL, editStr(rmodelEt, prefs.str(Prefs.K_RMODEL, "")));
        prefs.setI(Prefs.K_RESULTS, Math.max(1, parseInt(resultsEt, prefs.i(Prefs.K_RESULTS, 5))));
        prefs.setI(Prefs.K_STEPS, Math.max(1, parseInt(stepsEt, prefs.i(Prefs.K_STEPS, 4))));
        // 这些是用户手填的性能参数：只保证为正，不再按机型加天花板。
        prefs.setI(Prefs.K_RESEARCH_ROUNDS, Math.max(1, parseInt(roundsEt, prefs.i(Prefs.K_RESEARCH_ROUNDS, 3))));
        prefs.setI(Prefs.K_EV_BUDGET, Math.max(500, parseInt(budgetEt, prefs.i(Prefs.K_EV_BUDGET, 4200))));
        prefs.setI(Prefs.K_EV_SEGS, Math.max(1, parseInt(segsEt, prefs.i(Prefs.K_EV_SEGS, 6))));
        prefs.setI(Prefs.K_DRILL, Math.max(0, parseInt(drillEt, prefs.i(Prefs.K_DRILL, 1))));
        prefs.setI(Prefs.K_SEARCH_TIMEOUT, Math.max(1000, parseInt(timeoutEt, prefs.i(Prefs.K_SEARCH_TIMEOUT, 22000))));
        prefs.setStr(Prefs.K_PROXY, editStr(proxyEt, prefs.str(Prefs.K_PROXY, "")));
        Util.configureProxy(prefs.str(Prefs.K_PROXY, ""));
        if (visionCb != null) prefs.setB(Prefs.K_VISION, visionCb.isChecked());
        if (asrCb != null) prefs.setB(Prefs.K_ASR_ON, asrCb.isChecked());
        if (asrLangEt != null) {
            String l = asrLangEt.getText().toString().trim();
            prefs.setStr(Prefs.K_ASR_LANG, l.length() == 0 ? "auto" : l);
        }
        if (ttsCb != null) prefs.setB(Prefs.K_TTS_ON, ttsCb.isChecked());
        if (ttsRateEt != null) {
            prefs.setF(Prefs.K_TTS_RATE, Math.max(0.5f, Math.min(2.0f, parseFloat(ttsRateEt, prefs.f(Prefs.K_TTS_RATE, 1.0f)))));
        }
        if (audioNativeCb != null) prefs.setB(Prefs.K_AUDIO_NATIVE, audioNativeCb.isChecked());
        if (attachCb != null) prefs.setB(Prefs.K_ALLOW_ATTACH, attachCb.isChecked());
        if (firstPartyCb != null) prefs.setB(Prefs.K_FIRSTPARTY, firstPartyCb.isChecked());
        if (autoTuneCb != null) prefs.setB(Prefs.K_AUTO_TUNE, autoTuneCb.isChecked());
        if (purifyCb != null) prefs.setB(Prefs.K_PURIFY, purifyCb.isChecked());
        if (purifyStrictCb != null) prefs.setB(Prefs.K_PURIFY_STRICT, purifyStrictCb.isChecked());
        if (allowWriteCb != null) prefs.setB(Prefs.K_ALLOW_WRITE, allowWriteCb.isChecked());
        if (noThinkCb != null) prefs.setB(Prefs.K_NO_THINK, noThinkCb.isChecked());
        if (extraEt != null) prefs.setStr(Prefs.K_EXTRA, extraEt.getText().toString());
        // 知识库 / 空闲卸载 / SearXNG
        if (kbCb != null) prefs.setB("kb_on", kbCb.isChecked());
        if (kbTopEt != null) prefs.setI("kb_top", Math.max(1, Math.min(12, parseInt(kbTopEt, 4))));
        if (idleCb != null) prefs.setB("idle_unload", idleCb.isChecked());
        if (idleMinEt != null) prefs.setI("idle_min", Math.max(1, Math.min(120, parseInt(idleMinEt, 5))));
        // 子智能体池 / 视频线
        if (subCb != null) prefs.setB("subagent_on", subCb.isChecked());
        if (subReaderEt != null) prefs.setStr("sub_reader_path", subReaderEt.getText().toString().trim());
        if (subCoderEt != null) prefs.setStr("sub_coder_path", subCoderEt.getText().toString().trim());
        if (subVisionEt != null) prefs.setStr("sub_vision_path", subVisionEt.getText().toString().trim());
        if (subPlannerEt != null) prefs.setStr("sub_planner_path", subPlannerEt.getText().toString().trim());
        if (subCtxEt != null) prefs.setI("sub_ctx", Math.max(512, parseInt(subCtxEt, 2048)));
        if (vidFramesEt != null) prefs.setI("vid_frames", Math.max(0, Math.min(24, parseInt(vidFramesEt, 0))));
        // 本地 API
        if (httpCb != null) prefs.setB("http_on", httpCb.isChecked());
        if (httpPortEt != null) prefs.setI("http_port", Math.max(1024, Math.min(65535, parseInt(httpPortEt, 11434))));
        if (httpLanCb != null) prefs.setB("http_lan", httpLanCb.isChecked());
        if (httpTokenEt != null) prefs.setStr("http_token", httpTokenEt.getText().toString().trim());
        if (searxEt != null) {
            String base = searxEt.getText().toString().trim();
            if (base.length() > 0 && !base.startsWith("http")) base = "http://" + base;
            prefs.setStr("searx_base", base);
        }
        // 生成与媒体（出图）：尺寸只保证为正，不按机型加天花板；在线通道自己会按 256–2048 处理。
        if (renderToolCb != null) prefs.setB(Prefs.K_TOOL_RENDER, renderToolCb.isChecked());
        if (sayToolCb != null) prefs.setB(Prefs.K_TOOL_SAY, sayToolCb.isChecked());
        if (imageCb != null) prefs.setB("image_gen_on", imageCb.isChecked());
        if (imageEngineRg != null) {
            View picked = imageEngineRg.findViewById(imageEngineRg.getCheckedRadioButtonId());
            Object tag = picked == null ? null : picked.getTag();
            prefs.setStr("image_engine", tag == null ? "auto" : String.valueOf(tag));
        }
        if (imageWEt != null) prefs.setI("image_w", Math.max(1, parseInt(imageWEt, prefs.i("image_w", 512))));
        if (imageHEt != null) prefs.setI("image_h", Math.max(1, parseInt(imageHEt, prefs.i("image_h", 512))));
        if (imageApiEt != null) prefs.setStr("image_api_base", imageApiEt.getText().toString().trim());
        if (imageKeyEt != null) prefs.setStr("image_api_key", imageKeyEt.getText().toString().trim());
        if (imageLocalModelEt != null) prefs.setStr("image_local_model", imageLocalModelEt.getText().toString().trim());
        if (imageLocalVaeEt != null) prefs.setStr("image_local_vae", imageLocalVaeEt.getText().toString().trim());
        if (imageLocalStepsEt != null) prefs.setI("image_local_steps", Math.max(1, parseInt(imageLocalStepsEt, 20)));
        if (imageLocalThreadsEt != null) prefs.setI("image_local_threads", Math.max(0, parseInt(imageLocalThreadsEt, 0)));
        if (imageLocalSamplerEt != null) prefs.setStr("image_local_sampler", imageLocalSamplerEt.getText().toString().trim());
        if (imageLocalNegativeEt != null) prefs.setStr("image_local_negative", imageLocalNegativeEt.getText().toString());
        if (imageLocalTimeoutEt != null) prefs.setI("image_local_timeout", Math.max(0, parseInt(imageLocalTimeoutEt, 0)));
        // 多媒体开关/投影器路径改了：立刻卸载模型，下一次提问会按新设置重新挂。
        boolean mediaChanged = origVision != prefs.visionOn()
                || origAudioNative != prefs.audioNative()
                || !origProj.equals(prefs.mmprojPath())
                || !origAudioMp.equals(prefs.audioMmproj());
        if (mediaChanged) {
            host.unloadModel();
            origVision = prefs.visionOn();
            origAudioNative = prefs.audioNative();
            origProj = prefs.mmprojPath();
            origAudioMp = prefs.audioMmproj();
        }
        Toast.makeText(ctx, "设置已保存", Toast.LENGTH_SHORT).show();
        refreshEngine();
        refreshHub();
        if (host != null) host.onSaved();
    }

    /** 把推荐值回填到输入框（不覆盖用户已保存的其它项）。 */
    private void fillTuned(DeviceProfile p) {
        if (p == null) return;
        if (ctxEt != null) ctxEt.setText(String.valueOf(p.ctx));
        if (threadsEt != null) threadsEt.setText(String.valueOf(p.threads));
        if (maxTokEt != null) maxTokEt.setText(String.valueOf(p.maxTokens));
        if (roundsEt != null) roundsEt.setText(String.valueOf(p.rounds));
        if (budgetEt != null) budgetEt.setText(String.valueOf(p.evidenceBudget));
        if (segsEt != null) segsEt.setText(String.valueOf(p.evidenceSegments));
        if (drillEt != null) drillEt.setText(String.valueOf(p.drillPages));
        if (deviceInfo != null) deviceInfo.setText(p.deviceLine() + "\n" + p.summary());
    }

    /** 懒加载后页面可能还没建，取不到控件就沿用已存的值，绝不能把已存配置清空。 */
    private static String editStr(EditText et, String def) {
        if (et == null) return def;
        return et.getText().toString().trim();
    }

    private static int parseInt(EditText et, int def) {
        if (et == null) return def;
        try {
            return Integer.parseInt(et.getText().toString().trim());
        } catch (Throwable t) {
            return def;
        }
    }

    private static float parseFloat(EditText et, float def) {
        if (et == null) return def;
        try {
            return Float.parseFloat(et.getText().toString().trim());
        } catch (Throwable t) {
            return def;
        }
    }

    private void modelDialog() {
        final String[] labels = ModelCatalog.labels();
        new AlertDialog.Builder(ctx)
                .setTitle("下载 GGUF 模型")
                .setItems(labels, new android.content.DialogInterface.OnClickListener() {
                    @Override
                    public void onClick(android.content.DialogInterface d, int which) {
                        if (which == labels.length - 1) {
                            customUrlDialog();
                            return;
                        }
                        if (host != null) host.downloadModel(ModelCatalog.url(which), ModelCatalog.file(which));
                    }
                })
                .setNegativeButton("取消", null)
                .show();
    }

    private void customUrlDialog() {
        final EditText et = new EditText(ctx);
        et.setHint("https://.../model.gguf");
        et.setTextColor(getResources().getColor(R.color.text));
        et.setHintTextColor(getResources().getColor(R.color.sub));
        et.setSingleLine(true);
        new AlertDialog.Builder(ctx)
                .setTitle("模型下载地址")
                .setView(et)
                .setPositiveButton("下载", new android.content.DialogInterface.OnClickListener() {
                    @Override
                    public void onClick(android.content.DialogInterface d, int w) {
                        String u = et.getText().toString().trim();
                        if (u.length() == 0) return;
                        String name = u.substring(u.lastIndexOf('/') + 1);
                        if (!name.endsWith(".gguf")) name = "model.gguf";
                        if (host != null) host.downloadModel(u, name);
                    }
                })
                .setNegativeButton("取消", null)
                .show();
    }
}
