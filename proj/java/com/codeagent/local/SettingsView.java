package com.codeagent.local;

import android.app.AlertDialog;
import android.content.Context;
import android.content.Intent;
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

        /** 选翻译专用模型（独立槽位，不顶替主模型）。 */
        void pickTranslateModel();

        void downloadModel(String url, String fileName);

        /**
         * 下载不设为主模型的文件（投影器、whisper、向量、出图）。
         * 以前批量补模型也走 downloadModel，结果下个 whisper 就把主模型改成了 .bin，必须分开。
         */
        void downloadExtra(String url, String fileName);

        /** 从公开仓库同步广告/垃圾规则（EasyList China、uBO uAssets、AdGuard 中文）。 */
        void syncAdRules();

        void unloadModel();

        /** 回收站恢复出一条会话后，把界面切到这条会话：不然内存里的会话号还是旧的，两边对不上。 */
        void onSessionRestored(String id);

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

        /** 拍一张照，交给视觉模型取字，存成文档并重建索引（全程本机）。 */
        void ingestPhoto();

        /** 把最近一段录音的转写整理成纪要（要点 / 待办 / 结论），落成工作区文件。 */
        void makeDigest();

        /** 本机接口的连接卡：地址、端口、令牌、给外部程序怎么用。每次现算。 */
        String httpCard();

        /** 通知读取权限有没有给（这条权限只能用户在系统设置里手动开）。 */
        boolean notifyAccess();

        /** 把已经收集到的通知做一次摘要。 */
        void digestNotifications();

        /** 性能与内存对照验收：固定输入、冷热两轮（会真加载模型跑两轮，几十秒）。 */
        void runPerfBench();

        /** 共存压测：能真跑的两路真跑，吃原生库的三路只算准入账。 */
        void runMemStress();
    }

    private static final String[] PAGE_TITLES = {
            "设置", "模型与推理", "联网研究", "音频与附件",
            "运行环境", "日志与自检", "数据与清理", "关于", "知识库", "子智能体", "API 服务",
            "备份与恢复", "模型文件管理", "生成与媒体", "运行资源补齐"};

    private final Context ctx;
    private final Prefs prefs;
    private final Host host;

    // 顶栏
    private TextView backView;
    private TextView titleView;
    private TextView saveTop;

    // 页面容器（0 总览，1..8 二级页）
    private final View[] pages = new View[15];
    private int curPage = 0;

    // 总览卡片副标题（保存后要刷）
    private final TextView[] hubSubs = new TextView[9];
    private TextView hubMode, hubModel, hubCtx, hubMem;
    private TextView hubDataCard;

    // 音频
    /** 朗读字数上限；0 = 全念。 */
    /** 免按键对话开关与两个判定参数。 */
    // 全双工（朗读时也能插话）
    // 记忆（三层里的后两层）
    /** 短期草稿条数上限：以前只读不写，界面没地方调。 */
    // 本机服务连接卡
    private SettingsHttpPage httpPage;
    // 每日早报
    // 生成与媒体（出图）
    // 工具开关：网页渲染与语音合成成文件
    // 打开设置页时的多媒体开关快照：保存时如果这几项变了，必须卸载模型重挂投影器，
    // 否则 mtmd 还挂着旧文件，用户会以为“改了没生效”。
    private boolean origVision, origAudioNative;
    private String origProj = "", origAudioMp = "";
    /** 随机种子：0 每次随机，固定值可复现。以前只读不写，界面上根本改不了。 */
    /** 下面三项以前只在代码里读、设置页没有入口，用户根本调不到。 */
    private TextView headerMeta;
    // 知识库
    // SearXNG
    // 空闲卸载
    // 子智能体 / 视频线
    // 本地 API

    /** 自检结果输出（日志页）。 */

    /** 控件工厂：分组标题、说明、勾选框、输入框、按钮、保存条都在这里造，样式只有一份。 */
    private final UiKit ui;

    public SettingsView(Context c, Prefs prefs, Host host) {
        super(c);
        this.ctx = c;
        this.prefs = prefs;
        this.host = host;
        this.ui = new UiKit(c);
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
        pages[13] = holder(13);
        pages[14] = holder(14);
        for (View v : pages) {
            pageHost.addView(v, new FrameLayout.LayoutParams(
                    FrameLayout.LayoutParams.MATCH_PARENT, FrameLayout.LayoutParams.MATCH_PARENT));
        }
        if (modelPage != null) modelPage.syncMode();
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
        if (modelPage != null) modelPage.refreshMmproj();
        if (modelPage != null) modelPage.syncMode();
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
            case 14: return buildPackPage();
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
        int ctx = prefs.i(Prefs.K_CTX, Prefs.DEF_CTX);
        String ctxS = ctx >= 1024 ? Math.round(ctx / 1024f) + "K" : String.valueOf(ctx);
        // 顶栏上方那枚状态 chip 已经显示完整模型名，这里不再重复，只放真正会变的运行参数，
        // 否则「模型名 + ctx + 线程 + 保存按钮」在窄屏上一定被截断。
        return (prefs.isLocal() ? "本地 · ctx" + ctxS : "云端 · " + model)
                + " · " + prefs.i(Prefs.K_THREADS, 4) + "线程";
    }

    /** 规则同步完成后由 MainActivity 回调，把数量刷到页面上。 */
    public void refreshAdRuleStatus() {
        if (webPage != null) webPage.refreshAdRuleStatus();
    }

    private ScrollView wrapPage(LinearLayout body) { return ui.wrapPage(body); }

    private LinearLayout newBody() { return ui.newBody(); }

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

        body.addView(groupLabel("找功能"));

        // 13 个入口一个都没删，只是按「你要干什么」分组，并加一个搜索框。
        // 分组口径：推理与模型 / 联网与检索 / 生成与媒体 / 环境与运维 / 数据与关于。
        final LinearLayout navBox = new LinearLayout(ctx);
        navBox.setOrientation(LinearLayout.VERTICAL);
        final LinearLayout cards = new LinearLayout(ctx);
        cards.setOrientation(LinearLayout.VERTICAL);

        EditText search = new EditText(ctx);
        search.setHint("搜功能：模型 / 出图 / 沙箱 / 知识库 / API / 清理…");
        search.setSingleLine(true);
        search.setTextSize(13.5f);
        search.setTextColor(getResources().getColor(R.color.text));
        search.setHintTextColor(getResources().getColor(R.color.sub));
        search.setBackground(roundFill(getResources().getColor(R.color.card), 18, true));
        int sp2 = Util.dp(ctx, 14);
        search.setPadding(sp2, Util.dp(ctx, 9), sp2, Util.dp(ctx, 9));
        LinearLayout.LayoutParams qlp = new LinearLayout.LayoutParams(
                LinearLayout.LayoutParams.MATCH_PARENT, LinearLayout.LayoutParams.WRAP_CONTENT);
        qlp.bottomMargin = Util.dp(ctx, 10);
        navBox.addView(search, qlp);
        navBox.addView(cards);
        body.addView(navBox);

        fillNav(cards, "");
        search.addTextChangedListener(new android.text.TextWatcher() {
            public void beforeTextChanged(CharSequence s, int st, int cnt, int after) { }

            public void onTextChanged(CharSequence s, int st, int before, int cnt) {
                fillNav(cards, s == null ? "" : s.toString());
            }

            public void afterTextChanged(android.text.Editable e) { }
        });

        return body;
    }

    /**
     * 设置总览的入口表：{分组, 图标, 标题, 副标题, 页面下标, 搜索关键词}。
     * 顺序就是分组顺序；下标对应 {@link #PAGE_TITLES}。
     */
    private static final String[][] NAV = {
            {"推理与模型", "🧠", "模型与推理", "模型文件、视觉投影器、采样参数、云端 API", "1",
                    "模型 推理 采样 云端 api 投影器 gguf 温度"},
            {"推理与模型", "🗂", "模型文件管理", "看清每个文件的体积与角色，设主模型 / 删除 / 绑定槽位", "12",
                    "模型 文件 管理 删除 绑定 槽位 体积"},
            {"推理与模型", "🧩", "子智能体", "按角色挂小模型：读页 / 写码 / 看视频帧 / 做计划", "9",
                    "子智能体 池 角色 分工"},
            {"联网与检索", "🌐", "联网研究", "搜索引擎、证据预算、代理、网页净化", "2",
                    "联网 搜索 引擎 代理 证据 网页"},
            {"联网与检索", "📚", "知识库（RAG）", "把工作区文档建成向量索引，提问时自动引用", "8",
                    "知识库 rag 向量 索引 文档 记忆"},
            {"联网与检索", "🔌", "API 服务", "把手机模型开成 Ollama / OpenAI 兼容接口", "10",
                    "api 服务 ollama openai 令牌 端口"},
            {"生成与媒体", "🎨", "生成与媒体", "出图、出视频、本地音乐、走哪条路", "13",
                    "生成 媒体 出图 图片 视频 音乐 扩散"},
            {"生成与媒体", "🎧", "音频与附件", "本地转写、系统朗读、原生音频、📎 附件", "3",
                    "音频 转写 whisper 朗读 tts 语音 附件"},
            {"环境与运维", "🧪", "运行环境", "Linux 沙箱装 Node/gcc、网络诊断、完整底座", "4",
                    "环境 沙箱 linux node gcc 底座 网络 诊断"},
            {"环境与运维", "📜", "日志与自检", "流水线 / 检索 / 证据 / 崩溃等日志 + 一键自检", "5",
                    "日志 自检 崩溃 排障"},
            {"环境与运维", "📦", "运行资源补齐", "可下载大件清单、体积账、逐项进度与重试", "14",
                    "资源 下载 补齐 模型 大件 安装 首次 联网 体积"},
            {"数据与关于", "💾", "备份与恢复", "配置 + 会话 + 模型清单，一键导出/导入", "11",
                    "备份 恢复 导出 导入"},
            {"数据与关于", "🧹", "数据与清理", "一键清空对话、日志、工作区、记忆", "6",
                    "清理 清空 删除 空间 记忆"},
            {"数据与关于", "ℹ️", "关于", "版本、原生库、设备与工作区路径", "7",
                    "关于 版本 设备 路径 信息"},
    };

    /** 按关键词重排入口卡：分组标题跟着结果走，命中 0 条时给一句话而不是空白。 */
    private void fillNav(LinearLayout box, String raw) {
        if (box == null) return;
        box.removeAllViews();
        String q = raw == null ? "" : raw.trim().toLowerCase(java.util.Locale.US);
        String lastGroup = null;
        int shown = 0;
        for (String[] it : NAV) {
            String hay = (it[0] + " " + it[2] + " " + it[3] + " " + it[5]).toLowerCase(java.util.Locale.US);
            if (q.length() > 0 && !hay.contains(q)) continue;
            if (!it[0].equals(lastGroup)) {
                box.addView(groupLabel(it[0]));
                lastGroup = it[0];
            }
            navCard(box, it[1], it[2], it[3], Integer.parseInt(it[4]));
            shown++;
        }
        if (shown == 0) {
            TextView tip = new TextView(ctx);
            tip.setText("没有匹配的入口。清空搜索可看全部 " + NAV.length + " 项（功能没有删，只是被筛掉了）。");
            tip.setTextSize(12.5f);
            tip.setTextColor(getResources().getColor(R.color.sub));
            tip.setPadding(Util.dp(ctx, 4), Util.dp(ctx, 14), Util.dp(ctx, 4), Util.dp(ctx, 14));
            box.addView(tip);
        }
    }

    private TextView statCell(LinearLayout parent, String label, String value) {
        return ui.statCell(parent, label, value);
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

    /** 供首屏能力面板跳转到指定设置页（1..13），不用先回总览。 */
    public void openPage(int idx) {
        if (idx < 0 || idx >= pages.length) return;
        open(idx);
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
        // 页面是懒建一次就缓存的：再进来时不会重建，完整性那行会停在旧结论上。
        // 每次进「模型与推理」都按当前文件重算一次（只是 stat 一下，不读文件）。
        if (idx == 1 && modelPage != null) modelPage.refreshInfo();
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
        if (hubCtx != null) hubCtx.setText(String.valueOf(prefs.i(Prefs.K_CTX, Prefs.DEF_CTX)));
        DeviceProfile p = new DeviceProfile(ctx);
        if (hubMem != null) hubMem.setText(p.availMb + "M");
        TextView th = findThreadCell();
        if (th != null) th.setText(String.valueOf(prefs.i(Prefs.K_THREADS, p.threads)));
        if (hubSubs[1] != null) {
            hubSubs[1].setText("上下文 " + prefs.i(Prefs.K_CTX, Prefs.DEF_CTX)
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
            hubSubs[8].setText((prefs.b(Prefs.K_KB_ON, true) ? "自动检索开" : "自动检索关")
                    + (n == 0 ? " · 还没有索引" : " · 已索引 " + n + " 段"));
        }
        if (modelPage != null) modelPage.syncMode();
    }

    private TextView findThreadCell() {
        // 状态卡里第二个格子是线程：按 tag 找回来，避免再多存一个字段
        View v = findViewWithTag("threads");
        return v instanceof TextView ? (TextView) v : null;
    }

    // ---------------------------------------------------------------- 二级：模型与推理


    // ---------------------------------------------------------------- 二级：联网研究

    private SettingsWebPage webPage;
    /** 运行环境页要留引用：里面的性能上限输入框要在保存时取值。 */
    private SettingsEnvPage envPage;

    private LinearLayout buildWebPage() {
        if (webPage == null) {
            webPage = new SettingsWebPage(ctx, ui, prefs, new SettingsWebPage.Host() {
                @Override
                public void syncAdRules() {
                    if (host != null) host.syncAdRules();
                }

                @Override
                public void onTuned(DeviceProfile p) {
                    fillTuned(p);
                }
            });
        }
        return webPage.build();
    }

    // ---------------------------------------------------------------- 二级：音频与附件

    private SettingsAudioPage audioPage;

    private LinearLayout buildAudioPage() {
        if (audioPage == null) {
            audioPage = new SettingsAudioPage(ctx, ui, prefs, new SettingsAudioPage.Host() {
                @Override
                public void pickAsrModel() {
                    if (host != null) host.pickAsrModel();
                }

                @Override
                public void downloadAsrModel() {
                    if (host != null) host.downloadAsrModel();
                }

                @Override
                public void ttsPreview() {
                    if (host != null) host.ttsPreview();
                }

                @Override
                public void pickAudioMmproj() {
                    if (host != null) host.pickAudioMmproj();
                }

                @Override
                public void downloadAudioMmproj() {
                    if (host != null) host.downloadAudioMmproj();
                }

                @Override
                public void downloadModel(String url, String fileName) {
                    if (host != null) host.downloadModel(url, fileName);
                }

                @Override
                public void makeDigest() {
                    if (host != null) host.makeDigest();
                }

                @Override
                public void digestNotifications() {
                    if (host != null) host.digestNotifications();
                }

                @Override
                public boolean notifyAccess() {
                    return host != null && host.notifyAccess();
                }

                @Override
                public void onSaved() {
                    if (host != null) host.onSaved();
                    open(0);
                }
            });
        }
        return audioPage.build();
    }

    // ---------------------------------------------------------------- 二级：运行环境

    /** 运行环境整页已经搬到独立页面类，这里只留转发。 */
    private LinearLayout buildEnvPage() {
        if (envPage == null) envPage = new SettingsEnvPage(ctx, ui, prefs);
        return envPage.build();
    }


    /** 数据与清理整页已经搬到独立页面类，这里只留转发。 */
    private LinearLayout buildCleanPage() {
        return new SettingsCleanPage(ctx, ui, new SettingsCleanPage.Host() {
            public void factoryReset() {
                host.factoryReset();
            }

            public void clearChatHistory() {
                host.clearChatHistory();
            }

            public void clearLogs() {
                host.clearLogs();
            }

            public void clearWorkspace() {
                host.clearWorkspace();
            }

            public String dataSummary() {
                return host.dataSummary();
            }

            public void onSessionRestored(String id) {
                if (host != null) host.onSessionRestored(id);
            }

            public void rebuildInfo() {
                SettingsView.this.rebuildInfo();
            }

            public void refreshHub() {
                SettingsView.this.refreshHub();
            }
        }).build();
    }


    /** 日志与自检整页已经搬到独立页面类，这里只留一句转发。 */
    private LinearLayout buildLogPage() {
        return new SettingsLogPage(ctx, ui, new SettingsLogPage.Host() {
            public void showLog(String n) {
                host.showLog(n);
            }

            public void clearLogs() {
                host.clearLogs();
            }

            public void onLogsCleared() {
                rebuildInfo();
            }

            public void runMemStress() {
                if (host != null) host.runMemStress();
            }
        }).build();
    }


    /** 跑本机自检：后台线程执行，结果回填到日志页的 TextView。mode 0=全部 1=账本 2=DDG 3=锚词 4=搜索 5=校验 */

    // ---------------------------------------------------------------- 二级：子智能体 & 视频线

    private SettingsSubPage subPage;

    private LinearLayout buildSubPage() {
        if (subPage == null) {
            subPage = new SettingsSubPage(ctx, ui, prefs, new SettingsSubPage.Host() {
                @Override
                public void pickSubModel(String role) {
                    if (host != null) host.pickSubModel(role);
                }

                @Override
                public void onSaved() {
                    if (host != null) host.onSaved();
                    open(0);
                }
            });
        }
        return subPage.build();
    }

    /** 导入完成后由 Activity 回填，用户能立刻看到新路径。 */
    public void setSubPath(String role, String path) {
        if (subPage != null) subPage.setSubPath(role, path);
    }

    // ---------------------------------------------------------------- 二级：本地 API

    /** 本地 API 整页已经搬到独立页面类，这里只留转发。 */
    private LinearLayout buildHttpPage() {
        httpPage = new SettingsHttpPage(ctx, ui, prefs, new SettingsHttpPage.Host() {
            public String httpCard() {
                return host.httpCard();
            }

            public void onSave() {
                saveAll();
                open(0);
            }
        });
        return httpPage.build();
    }

    /** Activity 启停服务后回填状态，让用户一眼看到「到底在不在跑」。 */
    public void setHttpStatus(String s) {
        if (httpPage != null) httpPage.setStatus(s);
    }

    // ---------------------------------------------------------------- 二级：备份与恢复


    /** 备份与恢复整页已经搬到独立页面类，这里只留转发。 */
    private LinearLayout buildBackupPage() {
        return new SettingsBackupPage(ctx, ui, new SettingsBackupPage.Host() {
            public void exportBackup() {
                host.exportBackup();
            }

            public void importBackup() {
                host.importBackup();
            }
        }).build();
    }

    private SettingsImagePage imagePage;

    private LinearLayout buildImagePage() {
        if (imagePage == null) {
            imagePage = new SettingsImagePage(ctx, ui, prefs, new SettingsImagePage.Host() {
                @Override
                public void onSaved() {
                    if (host != null) host.onSaved();
                    open(0);
                }
            });
        }
        return imagePage.build();
    }

    // ---------------------------------------------------------------- 二级：运行资源补齐

    /**
     * 「运行资源补齐」页：说清哪些东西随着安装包进（不能下载的：推理引擎、两套 ABI、界面），
     * 哪些是装完联网才下的（可下载的大件权重），并列出这台机器处方里每一项的体积与是否已在手机上。
     */
    private LinearLayout buildPackPage() {
        LinearLayout body = ui.newBody();
        body.addView(ui.groupLabel("哪些是「可下载、不随包」的（你点了才会下）"));

        ModelPlan.Plan plan = ModelPlan.build(ctx);
        long total = 0;
        int missing = 0;
        java.util.LinkedHashMap<String, ModelPlan.Need> uniq = new java.util.LinkedHashMap<String, ModelPlan.Need>();
        if (plan.caps != null) {
            for (ModelPlan.Capability cap : plan.caps) {
                if (cap.needs == null) continue;
                for (ModelPlan.Need nd : cap.needs) {
                    if (!uniq.containsKey(nd.file)) uniq.put(nd.file, nd);
                }
            }
        }
        java.io.File dir = ModelDir.dir(ctx);
        long optTotal = 0;
        int optMissing = 0;
        for (ModelPlan.Need nd : uniq.values()) {
            java.io.File f = new java.io.File(dir, nd.file);
            boolean ok = f.isFile() && f.length() > 32L * 1024 * 1024;
            if (ok) continue;
            long sz = (long) (nd.gb * 1024.0 * 1024.0 * 1024.0);
            if (nd.optional) {
                optTotal += sz;
                optMissing++;
            } else {
                total += sz;
                missing++;
            }
        }

        body.addView(ui.hint("本机档位：" + plan.tier + "（按当前可用内存算，不是按物理内存）\n"
                + "必需待下载 " + missing + " 项 · 约 " + Util.humanSize(total) + "\n"
                + "可选大件 " + optMissing + " 项 · 约 " + Util.humanSize(optTotal)
                + "（音乐 / 子模型；计费网络下自动跳过，连 Wi-Fi 再下）\n"
                + "这些是模型权重，几百 MB 到几个 GB，放进安装包会让包体翻几倍。"
                + "默认不自动下载：你点下面的按钮才下，带断点续传；也可以不下，"
                + "自己把 GGUF 拷进模型目录，一样能选上。"));

        body.addView(ui.groupLabel("随安装包进、不下载的东西（缺一个就没法起）"));
        body.addView(ui.hint("• 推理引擎：libllama / libggml-cpu-*（15 档微架构）/ libggml-opencl / "
                + "libggml-vulkan / libmtmd\n"
                + "• 生成引擎：libsdcli（出图）、libaudiocppcli（本地音乐）\n"
                + "• 两套 ABI 切片：arm64-v8a + x86_64，装到哪台机器由系统按 primaryCpuAbi 自己选\n"
                + "• 转写引擎 libwhisperjni、界面与代码\n"
                + "这些不是「可以联网拿」的东西：原生库必须随包装才能在 Android 上被执行，"
                + "所以一个都不裁。"));

        body.addView(ui.groupLabel("清单与状态"));
        for (ModelPlan.Need nd : uniq.values()) {
            java.io.File f = new java.io.File(dir, nd.file);
            boolean ok = f.isFile() && f.length() > 32L * 1024 * 1024;
            body.addView(ui.hint((ok ? "✅ " : "⬜ ") + nd.role + " · " + nd.file + "\n"
                    + "     " + String.format("%.2f GB", nd.gb)
                    + (ok ? " · 已在手机上 " + Util.humanSize(f.length())
                    : " · 待下载 · " + nd.url)));
        }

        body.addView(ui.groupLabel("现在重跑一次（只补缺的）"));
        body.addView(ui.button("立即检查并补齐", new View.OnClickListener() {
            @Override
            public void onClick(View v) {
                if (!(ctx instanceof android.app.Activity)) return;
                final android.app.Activity a = (android.app.Activity) ctx;
                FirstRunSetup.run(a, new Runnable() {
                    @Override
                    public void run() {
                        if (host != null) host.onSaved();
                        rebuildPackPage();
                    }
                });
            }
        }));
        body.addView(ui.hint("下载在后台线程跑，界面可关；断网会停在「等待网络」，来网自动续传。"
                + "全部成功才会记一次完成状态，缺哪项随时回这页看。"));
        return body;
    }

    /** 补齐完成或重新进入本页时，把这个页面重建一遍（体积与状态要现算）。 */
    private void rebuildPackPage() {
        if (pages == null || pages.length <= 14) return;
        View v = pages[14];
        if (!(v instanceof FrameLayout)) return;
        FrameLayout host14 = (FrameLayout) v;
        host14.removeAllViews();
        host14.addView(wrapPage(buildPackPage()), new FrameLayout.LayoutParams(
                FrameLayout.LayoutParams.MATCH_PARENT, FrameLayout.LayoutParams.MATCH_PARENT));
    }

    // ---------------------------------------------------------------- 二级：模型管理

    private SettingsModelMgrPage modelMgrPage;

    private LinearLayout buildModelMgrPage() {
        if (modelMgrPage == null) {
            modelMgrPage = new SettingsModelMgrPage(ctx, ui, prefs, new SettingsModelMgrPage.Host() {
                @Override
                public void unloadModel() {
                    if (host != null) host.unloadModel();
                }

                @Override
                public void pickGgufFile() {
                    if (host != null) host.pickGgufFile();
                }

                @Override
                public void downloadExtra(String url, String fileName) {
                    if (host != null) host.downloadExtra(url, fileName);
                }
            });
        }
        return modelMgrPage.build();
    }

    /** 模型文件有增删后刷新列表（导入 gguf 完成时由 Activity 调用）。 */
    public void refreshModels() {
        if (modelMgrPage != null) modelMgrPage.refreshModels();
    }

    // ---------------------------------------------------------------- 二级：知识库（RAG）

    private SettingsModelPage modelPage;

    private LinearLayout buildModelPage() {
        if (modelPage == null) {
            modelPage = new SettingsModelPage(ctx, ui, prefs, new SettingsModelPage.Host() {
                @Override
                public void pickGgufFile() {
                    if (host != null) host.pickGgufFile();
                }

                @Override
                public void pickMmprojFile() {
                    if (host != null) host.pickMmprojFile();
                }

                @Override
                public void pickTranslateModel() {
                    if (host != null) host.pickTranslateModel();
                }

                @Override
                public void downloadModel(String url, String fileName) {
                    if (host != null) host.downloadModel(url, fileName);
                }

                @Override
                public void unloadModel() {
                    if (host != null) host.unloadModel();
                }

                @Override
                public void onSaved() {
                    if (host != null) host.onSaved();
                    open(0);
                }

                @Override
                public void refreshHub() {
                    refreshHub();
                }

                @Override
                public void runPerfBench() {
                    if (host != null) host.runPerfBench();
                }
            });
        }
        return modelPage.build();
    }
    private SettingsKbPage kbPage;

    private LinearLayout buildKbPage() {
        if (kbPage == null) {
            kbPage = new SettingsKbPage(ctx, ui, prefs, new SettingsKbPage.Host() {
                @Override
                public void pickDocs() {
                    if (host != null) host.pickDocs();
                }

                @Override
                public void ingestPhoto() {
                    if (host != null) host.ingestPhoto();
                }

                @Override
                public void onSaved() {
                    if (host != null) host.onSaved();
                    open(0);
                }
            });
        }
        return kbPage.build();
    }

    // ---------------------------------------------------------------- 二级：关于

    private SettingsAboutPage aboutPage;

    private LinearLayout buildAboutPage() {
        if (aboutPage == null) {
            aboutPage = new SettingsAboutPage(ctx, ui, new SettingsAboutPage.Host() {
                @Override
                public void openPage(int idx) {
                    open(idx);
                }
            });
        }
        LinearLayout body = aboutPage.build();
        aboutPage.refresh();
        return body;
    }

    // ---------------------------------------------------------------- 状态刷新

    public void rebuildInfo() {
        if (modelPage != null) modelPage.refreshInfo();
        refreshAudioInfo();
        if (curPage == 0) refreshHub();
    }


    /** 音频区状态：语音模型文件、whisper 版本、朗读引擎，三样都摆出来。 */
    public void refreshAudioInfo() {
        if (audioPage != null) audioPage.refreshAudioInfo();
    }

    public void refreshEngine() {
        if (webPage != null) webPage.refreshEngine();
    }

    /** 导入文档 / 建完索引后回填空闲状态。 */
    public void refreshKb() {
        if (kbPage != null) kbPage.refreshKb();
    }

    /** MainActivity 拿到系统 TTS 就绪信息后回填，设置页就能显示"能不能念、用的哪个引擎"。 */
    public void setTtsInfo(String info) {
        if (audioPage != null) audioPage.setTtsInfo(info);
    }
    static String engineLabel(String k) {
        if ("ddg".equals(k)) return "DuckDuckGo Lite";
        if ("so360".equals(k)) return "360 搜索";
        if ("hn".equals(k)) return "Hacker News（公开 API）";
        if ("so".equals(k)) return "Stack Overflow（公开 API）";
        if ("github".equals(k)) return "GitHub 仓库（官方 API）";
        if ("searx".equals(k)) return "SearXNG";
        return "Bing";
    }


    private void stylePill(TextView tv, boolean on) { ui.stylePill(tv, on); }

    // ---------------------------------------------------------------- 小控件

    /** 大圆角填充 + 可选水波纹（Material 的「按下有反应」就靠这一层）。 */
    private android.graphics.drawable.Drawable roundFill(int color, int radiusDp, boolean ripple) {
        return ui.roundFill(color, radiusDp, ripple);
    }

    private TextView pill(String label, OnClickListener l) { return ui.pill(label, l); }

    /** 后台装包，装完顺手刷新能力行，避免界面卡在“安装中”没人管。 */

    private TextView button(String label, OnClickListener l) { return ui.button(label, l); }

    private CheckBox check(String label, boolean on) { return ui.check(label, on); }

    /** 分组小标题：小字号 + 加字距，Material 3 里靠这个拉开层级，不用大标题堆。 */
    private TextView groupLabel(String s) { return ui.groupLabel(s); }

    private TextView hint(String s) { return ui.hint(s); }

    private TextView saveButton() {
        return ui.saveButton(new Runnable() {
            public void run() {
                saveAll();
                open(0);
            }
        });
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

    private EditText fieldGroup(LinearLayout parent, String label, String value, int inputType) {
        return ui.fieldGroup(parent, label, value, inputType);
    }

    private void saveAll() {
        // 懒加载：没建过的页取不到输入框，此时必须沿用已存值，不能写死默认值把调好的参数冲掉
        if (modelPage != null) modelPage.save();
        if (webPage != null) webPage.save();
        // 运行环境页的性能上限（扫描条数/递归层数/底座上限/答案复用）
        if (envPage != null) envPage.apply();
        if (audioPage != null) audioPage.save();
        // 记忆三层里的后两层
        if (kbPage != null) kbPage.save();
        // 知识库 / 空闲卸载 / SearXNG
        // 子智能体池 / 视频线
        if (subPage != null) subPage.save();
        // 本地 API：整页已独立，保存由它自己负责；没打开过这一页就跳过
        if (httpPage != null) httpPage.save();
        // 生成与媒体（出图）：尺寸只保证为正，不按机型加天花板；在线通道自己会按 256–2048 处理。
        if (imagePage != null) imagePage.save();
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
        if (modelPage != null) modelPage.applyTuned(p.ctx, p.threads, p.maxTokens);
        if (webPage != null) webPage.fillTuned(p);
    }

    /** 懒加载后页面可能还没建，取不到控件就沿用已存的值，绝不能把已存配置清空。 */
    private static String editStr(EditText et, String def) {
        if (et == null) return def;
        return et.getText().toString().trim();
    }

    /** 取输入框原文；控件还没建就返回 null，交给 SettingRule 回落已存值。 */
    static String raw(EditText et) {
        return et == null ? null : et.getText().toString();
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

}
