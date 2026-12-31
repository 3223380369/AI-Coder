package com.codeagent.local;

import android.content.ClipData;
import android.content.ClipboardManager;
import android.content.Context;
import android.app.AlertDialog;
import android.graphics.Color;
import android.graphics.Typeface;
import android.graphics.drawable.GradientDrawable;
import android.os.Handler;
import android.os.Looper;
import android.text.InputType;
import android.view.Gravity;
import android.view.View;
import android.view.inputmethod.EditorInfo;
import android.widget.EditText;
import android.widget.FrameLayout;
import android.widget.HorizontalScrollView;
import android.widget.LinearLayout;
import android.widget.ScrollView;
import android.widget.TextView;
import android.widget.Toast;

import java.util.List;

/** 对话页：流式输出 + 工具过程提示 + 历史恢复。 */
public class ChatView extends LinearLayout implements Agent.Listener {

    public interface Host {
        void openUrl(String url);

        /** 让 Activity 拉起系统文件选择器：图片走视觉，文本文件直接读正文进提示词。 */
        void pickAttachment();

        /** 拍一张照，拍完直接当附件进对话（走视觉模型）。 */
        void pickCamera();

        /** 从相册选一张图，选完直接当附件进对话。 */
        void pickGallery();

        /** 点 🎤：开始/结束录音（Activity 管权限、录音器与转写）。 */
        void micToggle();

        /** 回答结束：按设置决定要不要朗读。 */
        void speakAnswer(String text);

        /** 新提问开始时先掐掉还在念的上一条。 */
        void stopSpeak();

        /** 「停止」：生成、联网研究、朗读、录音、前台服务一次全停，不留后台线程。 */
        void stopEverything();

        /** 拍一张照，取字存进知识库（不进对话）。 */
        void ingestPhoto();

        /** 把这段文字本地翻译一遍，结果回填输入框。 */
        void translate(String text);
    }

    private final Context ctx;
    private final Agent agent;
    private final Host host;
    private final Handler ui = new Handler(Looper.getMainLooper());

    private final ScrollView scroll;
    private final LinearLayout list;
    private final EditText input;
    private final TextView sendBtn;
    private final TextView stopChip;

    private TextView streamView;
    private boolean streaming = false;
    private volatile String lastStreamText = "";
    private volatile long lastStreamUi = 0L;
    private boolean stickBottom = true;

    // 附件：一次只带一个（一张图 / 一个文本文件 / 一段语音转写），发完即清
    private String pendingImage = null;
    private String pendingName = null;
    private String pendingText = null;
    private String pendingVoice = null;    // 语音转写正文（送模型时以文字形式进去）
    private String pendingAudioPath = null; // 原始音频文件（模型支持“直接听”时才用它）
    private String pendingVideoPath = null; // 视频附件：提交时自动走 vid 流程（抽帧 + 音轨）
    private TextView attachChip;
    private TextView micBtn;
    private boolean recording = false;
    /** 免按键对话开着时，麦克风按钮显示成 🎧，录音时显示 ● 。 */
    private boolean handsFree = false;

    /** 聊天区一侧的基础留白（dp 转 px 后的值），宽屏时在这个基础上把内容居中。 */
    private int padSide = 12;

    /**
     * 屏幕尺寸一变就重算：横屏 / 折叠屏展开 / 平板 / 分屏时，内容不跟着无限拉宽，
     * 否则一行字横跨两千多像素，眼睛要来回甩。窄屏上这段等于没做事。
     */
    @Override
    protected void onSizeChanged(int w, int h, int oldw, int oldh) {
        super.onSizeChanged(w, h, oldw, oldh);
        if (w <= 0) return;
        int maxContent = Util.dp(ctx, 900);
        int side = Math.max(padSide, (w - maxContent) / 2);
        list.setPadding(side, padSide, side, padSide);
        // 高度比宽度还小的窗口（横屏）里，输入框最多占 3 行，把空间留给正文
        input.setMaxLines(h < w ? 3 : 6);
    }

    public ChatView(Context c, Agent agent, Host host) {
        super(c);
        this.ctx = c;
        this.agent = agent;
        this.host = host;
        setOrientation(VERTICAL);
        setBackgroundColor(getResources().getColor(R.color.bg));

        scroll = new ScrollView(ctx);
        scroll.setFillViewport(true);
        // 只有用户本来就在底部时才自动跟随；翻旧消息时不再被流式输出强行拽回底部（这是「UI 老跳」的主因）。
        scroll.setOnScrollChangeListener(new View.OnScrollChangeListener() {
            @Override
            public void onScrollChange(View v, int sx, int sy, int osx, int osy) {
                View child = scroll.getChildAt(0);
                if (child == null) return;
                stickBottom = (sy + scroll.getHeight() + Util.dp(ctx, 48)) >= child.getHeight();
            }
        });
        list = new LinearLayout(ctx);
        list.setOrientation(VERTICAL);
        int p = Util.dp(ctx, 12);
        padSide = p;
        list.setPadding(p, p, p, p);
        scroll.addView(list, new FrameLayout.LayoutParams(
                FrameLayout.LayoutParams.MATCH_PARENT, FrameLayout.LayoutParams.WRAP_CONTENT));
        addView(scroll, new LinearLayout.LayoutParams(
                LinearLayout.LayoutParams.MATCH_PARENT, 0, 1f));

        // 快捷指令
        HorizontalScrollView chips = new HorizontalScrollView(ctx);
        chips.setHorizontalScrollBarEnabled(false);
        LinearLayout chipRow = new LinearLayout(ctx);
        chipRow.setOrientation(HORIZONTAL);
        chipRow.setPadding(p, Util.dp(ctx, 4), p, Util.dp(ctx, 4));
        chipRow.addView(chip("联网查资料", "帮我联网搜索一下："));
        chipRow.addView(chip("看看我的代码", "用 LIST 看看工作区里有哪些文件，挑一个读一下并说明它做什么"));
        chipRow.addView(chip("写个新文件", "帮我新建一个 "));
        chipRow.addView(chip("解释报错", "我遇到一个报错，帮我分析原因并联网查证："));
        chips.addView(chipRow);
        addView(chips, new LinearLayout.LayoutParams(
                LinearLayout.LayoutParams.MATCH_PARENT, LinearLayout.LayoutParams.WRAP_CONTENT));

        // 输入区
        LinearLayout inputRow = new LinearLayout(ctx);
        inputRow.setOrientation(HORIZONTAL);
        inputRow.setGravity(Gravity.BOTTOM);
        inputRow.setPadding(p, Util.dp(ctx, 4), Util.dp(ctx, 8), Util.dp(ctx, 10));
        inputRow.setBackgroundColor(getResources().getColor(R.color.bg));

        input = new EditText(ctx);
        input.setHint("问我，或让我搜资料、读网页、改文件…");
        input.setHintTextColor(getResources().getColor(R.color.sub));
        input.setTextColor(getResources().getColor(R.color.text));
        input.setTextSize(14.5f);
        input.setBackground(round(getResources().getColor(R.color.card), 14));
        input.setPadding(Util.dp(ctx, 12), Util.dp(ctx, 10), Util.dp(ctx, 12), Util.dp(ctx, 10));
        input.setMinLines(1);
        input.setMaxLines(6);
        input.setInputType(InputType.TYPE_CLASS_TEXT | InputType.TYPE_TEXT_FLAG_MULTI_LINE
                | InputType.TYPE_TEXT_FLAG_CAP_SENTENCES);
        input.setImeOptions(EditorInfo.IME_ACTION_SEND | EditorInfo.IME_FLAG_NO_ENTER_ACTION);
        inputRow.addView(input, new LinearLayout.LayoutParams(0,
                LinearLayout.LayoutParams.WRAP_CONTENT, 1f));

        stopChip = new TextView(ctx);
        stopChip.setText("停止");
        stopChip.setTextSize(13f);
        stopChip.setTextColor(getResources().getColor(R.color.danger));
        stopChip.setPadding(Util.dp(ctx, 10), Util.dp(ctx, 10), Util.dp(ctx, 8), Util.dp(ctx, 10));
        stopChip.setVisibility(GONE);
        stopChip.setOnClickListener(new OnClickListener() {
            @Override
            public void onClick(View v) {
                if (host != null) host.stopEverything();
                else agent.stop();
            }
        });
        inputRow.addView(stopChip);

        // 语音按钮：点一下开始录音，再点一下结束并本地转写，转写结果直接进输入框
        micBtn = new TextView(ctx);
        micBtn.setText("🎤");
        micBtn.setTextSize(17f);
        micBtn.setGravity(Gravity.CENTER);
        micBtn.setPadding(Util.dp(ctx, 6), Util.dp(ctx, 8), Util.dp(ctx, 6), Util.dp(ctx, 8));
        micBtn.setOnClickListener(new OnClickListener() {
            @Override
            public void onClick(View v) {
                if (host != null) host.micToggle();
            }
        });
        inputRow.addView(micBtn, new LinearLayout.LayoutParams(
                LinearLayout.LayoutParams.WRAP_CONTENT, LinearLayout.LayoutParams.WRAP_CONTENT));

        // 附件按钮：点一下给三个入口——拍照 / 相册 / 文件。
        // 以前只有文件选择器，想拍张照得先存进相册再翻半天，手机上不合手。
        TextView attachBtn = new TextView(ctx);
        attachBtn.setText("📎");
        attachBtn.setTextSize(17f);
        attachBtn.setGravity(Gravity.CENTER);
        attachBtn.setPadding(Util.dp(ctx, 8), Util.dp(ctx, 8), Util.dp(ctx, 8), Util.dp(ctx, 8));
        attachBtn.setOnClickListener(new OnClickListener() {
            @Override
            public void onClick(View v) {
                if (host == null) return;
                new AlertDialog.Builder(ctx)
                        .setTitle("加一张图或一个文件")
                        .setItems(new String[]{"拍照问图", "从相册选", "选文件", "拍照取字存进知识库"},
                                new android.content.DialogInterface.OnClickListener() {
                                    @Override
                                    public void onClick(android.content.DialogInterface d, int which) {
                                        if (which == 0) host.pickCamera();
                                        else if (which == 1) host.pickGallery();
                                        else if (which == 3) host.ingestPhoto();
                                        else host.pickAttachment();
                                    }
                                })
                        .setNegativeButton("取消", null)
                        .show();
            }
        });
        inputRow.addView(attachBtn, new LinearLayout.LayoutParams(
                LinearLayout.LayoutParams.WRAP_CONTENT, LinearLayout.LayoutParams.WRAP_CONTENT));

        // 翻译按钮：把输入框里的话本地译一遍，结果回填输入框，发不发由你决定
        TextView trBtn = new TextView(ctx);
        trBtn.setText("译");
        trBtn.setTextSize(14f);
        trBtn.setTypeface(Typeface.DEFAULT_BOLD);
        trBtn.setTextColor(getResources().getColor(R.color.sub));
        trBtn.setGravity(Gravity.CENTER);
        trBtn.setPadding(Util.dp(ctx, 8), Util.dp(ctx, 8), Util.dp(ctx, 8), Util.dp(ctx, 8));
        trBtn.setOnClickListener(new OnClickListener() {
            @Override
            public void onClick(View v) {
                if (host == null) return;
                host.translate(input.getText().toString());
            }
        });
        inputRow.addView(trBtn, new LinearLayout.LayoutParams(
                LinearLayout.LayoutParams.WRAP_CONTENT, LinearLayout.LayoutParams.WRAP_CONTENT));

        sendBtn = new TextView(ctx);
        sendBtn.setText("发送");
        sendBtn.setTextSize(14f);
        sendBtn.setTextColor(0xFFFFFFFF);
        sendBtn.setTypeface(Typeface.DEFAULT_BOLD);
        sendBtn.setGravity(Gravity.CENTER);
        sendBtn.setPadding(Util.dp(ctx, 16), Util.dp(ctx, 11), Util.dp(ctx, 16), Util.dp(ctx, 11));
        sendBtn.setBackground(round(getResources().getColor(R.color.accent), 14));
        sendBtn.setOnClickListener(new OnClickListener() {
            @Override
            public void onClick(View v) {
                submit();
            }
        });
        inputRow.addView(sendBtn);

        addView(inputRow, new LinearLayout.LayoutParams(
                LinearLayout.LayoutParams.MATCH_PARENT, LinearLayout.LayoutParams.WRAP_CONTENT));

        // 附件提示条：挂在输入框上方，显示当前带的文件，点一下取消
        attachChip = new TextView(ctx);
        attachChip.setTextSize(12.5f);
        attachChip.setTextColor(getResources().getColor(R.color.accent));
        attachChip.setPadding(p, Util.dp(ctx, 2), p, Util.dp(ctx, 2));
        attachChip.setVisibility(GONE);
        addView(attachChip, new LinearLayout.LayoutParams(
                LinearLayout.LayoutParams.MATCH_PARENT, LinearLayout.LayoutParams.WRAP_CONTENT));
    }

    public EditText input() {
        return input;
    }

    /** 附件一次只带一个，换附件时必须把所有槽位先清干净，见 clearAll。 */
    private void clearAll() {
        pendingImage = null;
        pendingName = null;
        pendingText = null;
        pendingVoice = null;
        pendingAudioPath = null;
        pendingVideoPath = null;
    }

    /** 选中一张图（Activity 已把它复制到 App 私有目录，路径稳定，JNI 才能稳定读到）。 */
    public void attachImage(String absPath, String name) {
        clearAll();
        pendingImage = absPath;
        pendingName = name;
        refreshAttachChip();
    }

    /** 选中一个文本文件：正文直接抽出，进提示词；超长只留前 120K 字符并注明。 */
    public void attachText(String name, String text) {
        clearAll();
        pendingName = name;
        pendingText = text;
        refreshAttachChip();
    }

    /** 语音附件：本地 whisper 已经转成文字，这里只是把结果挂上（模型看到的是文字）。 */
    public void attachAudio(String name, String transcript) {
        attachAudio(name, transcript, null);
    }

    /** 语音附件 + 原始音频路径：模型若能直接“听”，走原生音频；否则只用文字。 */
    public void attachAudio(String name, String transcript, String audioPath) {
        clearAll();
        pendingName = name;
        pendingVoice = transcript;
        pendingAudioPath = audioPath;
        refreshAttachChip();
    }

    /** 视频附件：提交时不再走普通提示词，而是直接执行 vid（抽帧 + 音轨转写 + 视觉描述）。 */
    public void attachVideo(String name, String absPath) {
        clearAll();
        pendingName = name;
        pendingVideoPath = absPath;
        refreshAttachChip();
    }

    /** 录音中把麦克风状态画出来：录音时变红并显示秒数，方便确认"真的在录"。 */
    public void setMicState(final boolean rec, final int seconds, final float rms) {
        ui.post(new Runnable() {
            @Override
            public void run() {
                recording = rec;
                if (micBtn == null) return;
                if (rec) {
                    // 免按键模式下不说"再点一下结束"，只显示正在听
                    micBtn.setText((handsFree ? "● " : "■ ") + seconds + "s");
                    micBtn.setTextColor(getResources().getColor(R.color.danger));
                    int a = (int) Math.max(40, Math.min(255, 40 + rms * 1400));
                    micBtn.setBackground(round(Color.argb(a / 2, 220, 60, 60), 12));
                } else {
                    micBtn.setText(handsFree ? "🎧" : "🎤");
                    micBtn.setTextColor(getResources().getColor(
                            handsFree ? R.color.accent : R.color.text));
                    micBtn.setBackground(null);
                }
            }
        });
    }

    /** 免按键对话开/关时改麦克风按钮的样子：🎧 表示「一直听着」，再点一下退出。 */
    public void setHandsFree(final boolean on) {
        handsFree = on;
        ui.post(new Runnable() {
            @Override
            public void run() {
                if (micBtn == null || recording) return;
                micBtn.setText(on ? "🎧" : "🎤");
                micBtn.setTextColor(getResources().getColor(on ? R.color.accent : R.color.text));
            }
        });
    }

    public boolean isRecording() {
        return recording;
    }

    public void clearAttachment() {
        clearAll();
        refreshAttachChip();
    }

    private void refreshAttachChip() {
        if (attachChip == null) return;
        if (pendingName == null) {
            attachChip.setVisibility(GONE);
            return;
        }
        attachChip.setVisibility(VISIBLE);
        String icon = pendingVideoPath != null ? "🎬 " : (pendingImage != null ? "🖼 " : (pendingVoice != null ? "🎵 " : "📄 "));
        String tail = pendingVideoPath != null ? "（视频·提交后自动抽帧理解）"
                : (pendingVoice != null ? "（语音）" : "");
        attachChip.setText(icon + pendingName + tail + "  ✕");
        attachChip.setOnClickListener(new OnClickListener() {
            @Override
            public void onClick(View v) {
                clearAttachment();
            }
        });
    }

    public void prefill(String text) {
        input.setText(text);
        input.setSelection(input.getText().length());
        input.requestFocus();
    }

    public void submit() {
        String s = input.getText().toString().trim();
        // 只带附件不带字也算一次提问（默认问「这张图/这段语音里有什么」），否则用户还要手动补一句
        if (s.length() == 0 && pendingName == null) return;
        if (agent.isBusy()) {
            Toast.makeText(ctx, "先等当前任务结束，或点「停止」", Toast.LENGTH_SHORT).show();
            return;
        }
        String shown = s.length() == 0
                ? (pendingVideoPath != null ? "帮我理解这个视频"
                : (pendingVoice != null ? "帮我看看这段语音说了什么" : "这张图里有什么？")) : s;
        String full = shown;
        String img = pendingImage;
        String audio = pendingAudioPath;
        String video = pendingVideoPath;
        String label = pendingName;
        if (video != null) {
            // 视频是「执行任务」而不是「把字节塞进提示词」：直接交给 Agent 的 vid 流程
            full = "vid " + video + (s.length() == 0 ? "" : "\n" + s);
            img = null;
            audio = null;
        } else if (pendingVoice != null) {
            full = shown + "\n\n【语音转写：" + pendingName + "】\n" + pendingVoice;
        } else if (pendingText != null) {
            full = shown + "\n\n【附件：" + pendingName + "】\n```\n" + pendingText + "\n```";
        }
        // 内容比当前窗口大：先别发，把「装不下」和「点一下调多大」摆出来。
        // 直接发出去的结果是后面一大半被截掉，模型只能看开头，回答还像是正常的——最坑的就是这个。
        int target = needCtxFor(full.length());
        if (target > 0) {
            int cur = new Prefs(ctx).i(Prefs.K_CTX, Prefs.DEF_CTX);
            if (target > cur) {
                offerFit(full.length(), target, cur);
                return;
            }
        }
        if (host != null) host.stopSpeak();
        input.setText("");
        clearAttachment();
        appendUser(video != null ? ("🎬 " + label + " · " + shown) : (label == null ? shown : (label + " · " + shown)));
        agent.send(full, img, audio);
    }

    /**
     * 这段内容要多大窗口才装得下：装得下（或内容不大）就返回 0，装不下返回建议值。
     * 只有 8000 字以上才参与判断，免得普通提问也来烦人。
     */
    private int needCtxFor(int chars) {
        if (chars < 8000) return 0;
        double tok = chars / 1.5;                 // 中文大致 1.5 字一个词元，按上限估
        int need = (int) Math.ceil(tok) + 6144;   // 系统提示、工具说明、输出都留进来
        int step = 2048;
        need = ((need + step - 1) / step) * step;
        int cap = 131072;                          // 硬性封顶 128K，不自动跳更夸张的档
        if (ModelProfile.ctxTrain > 0) cap = Math.min(cap, ModelProfile.ctxTrain);
        return Math.min(need, cap);
    }

    /** 装不下时不当场发：把要调多大、多占多少内存说清楚，给一个按钮，点一下真改设置。 */
    private void offerFit(int chars, int target, int cur) {
        try {
            long avail = new DeviceProfile(ctx).availMb;
            int kvWant = ModelProfile.kvMbAt(target);
            int kvNow = ModelProfile.kvMbAt(cur);
            if (kvWant > 0 && kvWant > avail - 1500) {
                note("这段内容约 " + chars + " 字，整份读完要约 " + target + " 上下文，"
                        + "但当前可用内存只有 " + avail + "MB（光 KV 就要 " + kvWant
                        + "MB）。建议拆成几段发，或换个更小的模型。");
                return;
            }
            final int t = target;
            // 模型没加载过时拿不到真实 KV 参数，这时别硬报一个「多用 0MB」的假数字，直说算不出。
            String mem = (kvWant > 0)
                    ? "（多用约 " + Math.max(0, kvWant - kvNow) + "MB 内存）"
                    : "（模型还没加载，这次只算字数，不算内存）";
            noteAction("这段内容约 " + chars + " 字，当前上下文 " + cur + " 装不下，直接发只会读到前面一部分。",
                    "把上下文调到 " + target + mem,
                    new Runnable() {
                        @Override
                        public void run() {
                            new Prefs(ctx).setI(Prefs.K_CTX, t);
                            note("上下文已改成 " + t + "。现在点「发送」就行；模型会按新窗口重新加载，第一次慢一点。");
                        }
                    });
        } catch (Throwable ignored) {
        }
    }

    private TextView chip(String label, final String insert) {
        TextView tv = new TextView(ctx);
        tv.setText(label);
        tv.setTextSize(12f);
        tv.setTextColor(getResources().getColor(R.color.sub));
        tv.setPadding(Util.dp(ctx, 12), Util.dp(ctx, 6), Util.dp(ctx, 12), Util.dp(ctx, 6));
        GradientDrawable g = round(getResources().getColor(R.color.card), 20);
        g.setStroke(Util.dp(ctx, 1), getResources().getColor(R.color.cardAlt));
        tv.setBackground(g);
        LinearLayout.LayoutParams lp = new LinearLayout.LayoutParams(
                LinearLayout.LayoutParams.WRAP_CONTENT, LinearLayout.LayoutParams.WRAP_CONTENT);
        lp.rightMargin = Util.dp(ctx, 8);
        tv.setLayoutParams(lp);
        tv.setOnClickListener(new OnClickListener() {
            @Override
            public void onClick(View v) {
                prefill(insert);
            }
        });
        return tv;
    }

    private static GradientDrawable round(int color, int radiusDp) {
        GradientDrawable g = new GradientDrawable();
        g.setColor(color);
        g.setCornerRadius(radiusDp * 2.0f);
        return g;
    }

    // ------------------------------------------------------------------ 渲染

    public void appendUser(String text) {
        LinearLayout row = new LinearLayout(ctx);
        row.setGravity(Gravity.END);
        TextView tv = new TextView(ctx);
        tv.setText(text);
        tv.setTextColor(getResources().getColor(R.color.text));
        tv.setTextSize(14.5f);
        tv.setLineSpacing(Util.dp(ctx, 3), 1f);
        tv.setPadding(Util.dp(ctx, 12), Util.dp(ctx, 9), Util.dp(ctx, 12), Util.dp(ctx, 9));
        tv.setBackground(round(getResources().getColor(R.color.accentDim), 14));
        row.addView(tv);
        LinearLayout.LayoutParams lp = new LinearLayout.LayoutParams(
                LinearLayout.LayoutParams.MATCH_PARENT, LinearLayout.LayoutParams.WRAP_CONTENT);
        lp.bottomMargin = Util.dp(ctx, 12);
        row.setLayoutParams(lp);
        list.addView(row);
        stickBottom = true;
        scrollBottom();
    }

    private void showStream(String text) {
        if (streamView == null) {
            streamView = new TextView(ctx);
            streamView.setTextColor(getResources().getColor(R.color.text));
            streamView.setTextSize(14f);
            streamView.setTypeface(Typeface.MONOSPACE);
            streamView.setLineSpacing(Util.dp(ctx, 3), 1f);
            streamView.setTextIsSelectable(true);
            LinearLayout.LayoutParams lp = new LinearLayout.LayoutParams(
                    LinearLayout.LayoutParams.MATCH_PARENT, LinearLayout.LayoutParams.WRAP_CONTENT);
            lp.bottomMargin = Util.dp(ctx, 8);
            streamView.setLayoutParams(lp);
            list.addView(streamView);
        }
        String shown = visiblePart(text);
        // 100 毫秒内不重复刷：以前每来一小段就把整篇重设一遍，
        // 长回答时界面线程被 setText 拖住，翻页和滚动都卡。增量攒够 400 字也立刻刷，避免看起来卡住。
        long now = System.currentTimeMillis();
        if (now - lastStreamUi < 100 && shown.length() - lastStreamText.length() < 400) return;
        lastStreamText = shown;
        lastStreamUi = now;
        streamView.setText(shown.length() == 0 ? "⏳ 模型正在工作…" : shown);
        scrollBottom();
    }

    /** 流式输出时把思考块藏起来，只显示「思考中…」或真正的答案部分。 */
    static String visiblePart(String text) {
        if (text == null) return "";
        String open = "<" + "think" + ">";
        String close = "<" + "/" + "think" + ">";
        int a = text.indexOf(open);
        if (a < 0) return text;
        int b = text.indexOf(close, a + open.length());
        if (b < 0) {
            String head = text.substring(0, a).trim();
            return (head.length() > 0 ? head + "\n\n" : "") + "🤔 思考中…";
        }
        String merged = text.substring(0, a) + text.substring(b + close.length());
        return merged.trim().length() == 0 ? "🤔 思考中…" : merged;
    }

    /** 每条 AI 回答带时间戳：翻旧对话时一眼能看出这是哪一轮生成的，避免把旧结论当新结论。 */
    private void stamp(long ts) {
        if (ts <= 0) return;
        TextView tv = new TextView(ctx);
        String s = new java.text.SimpleDateFormat("MM-dd HH:mm:ss", java.util.Locale.CHINA)
                .format(new java.util.Date(ts));
        tv.setText("🕒 " + s + " 生成");
        tv.setTextSize(10.5f);
        tv.setTextColor(getResources().getColor(R.color.sub));
        tv.setPadding(Util.dp(ctx, 4), Util.dp(ctx, 2), 0, Util.dp(ctx, 3));
        list.addView(tv);
    }

    private void finishStream(String full) {
        if (streamView != null) {
            list.removeView(streamView);
            streamView = null;
        }
        // 收尾必须走同一套过滤：以前这里直接用原始全文渲染，
        // 万一思考块没在最末尾被剥掉，思考内容就会原样显示出来。
        String t = visiblePart(full == null ? "" : full).trim();
        if (t.length() == 0) return;
        stamp(System.currentTimeMillis());
        MarkdownView mv = new MarkdownView(ctx);
        mv.setLinkHandler(new MarkdownView.LinkHandler() {
            @Override
            public void onLink(String url) {
                if (host != null) host.openUrl(url);
            }
        });
        mv.render(t);
        LinearLayout.LayoutParams lp = new LinearLayout.LayoutParams(
                LinearLayout.LayoutParams.MATCH_PARENT, LinearLayout.LayoutParams.WRAP_CONTENT);
        lp.bottomMargin = Util.dp(ctx, 6);
        mv.setLayoutParams(lp);
        list.addView(mv);
        scrollBottom();
    }

    public void note(String text) {
        TextView tv = new TextView(ctx);
        tv.setText(text);
        tv.setTextColor(getResources().getColor(R.color.sub));
        tv.setTextSize(12f);
        tv.setLineSpacing(Util.dp(ctx, 2), 1f);
        tv.setPadding(Util.dp(ctx, 11), Util.dp(ctx, 8), Util.dp(ctx, 11), Util.dp(ctx, 8));
        GradientDrawable g = round(getResources().getColor(R.color.card), 10);
        g.setStroke(Util.dp(ctx, 1), getResources().getColor(R.color.cardAlt));
        tv.setBackground(g);
        LinearLayout.LayoutParams lp = new LinearLayout.LayoutParams(
                LinearLayout.LayoutParams.MATCH_PARENT, LinearLayout.LayoutParams.WRAP_CONTENT);
        lp.bottomMargin = Util.dp(ctx, 8);
        tv.setLayoutParams(lp);
        list.addView(tv);
        scrollBottom();
    }

    /** 带一个按钮的提示卡：用于「这份文档现在的上下文装不下，点一下调大」这种当场能做的事。 */
    public void noteAction(String text, String btn, final Runnable act) {
        LinearLayout box = new LinearLayout(ctx);
        box.setOrientation(LinearLayout.VERTICAL);
        box.setPadding(Util.dp(ctx, 11), Util.dp(ctx, 8), Util.dp(ctx, 11), Util.dp(ctx, 8));
        GradientDrawable g = round(getResources().getColor(R.color.card), 10);
        g.setStroke(Util.dp(ctx, 1), getResources().getColor(R.color.cardAlt));
        box.setBackground(g);
        TextView tv = new TextView(ctx);
        tv.setText(text);
        tv.setTextColor(getResources().getColor(R.color.sub));
        tv.setTextSize(12f);
        tv.setLineSpacing(Util.dp(ctx, 2), 1f);
        box.addView(tv);
        TextView b = new TextView(ctx);
        b.setText(btn);
        b.setTextColor(getResources().getColor(R.color.accent));
        b.setTextSize(12.5f);
        b.setPadding(0, Util.dp(ctx, 6), 0, 0);
        b.setOnClickListener(new OnClickListener() {
            @Override
            public void onClick(View v) {
                act.run();
            }
        });
        box.addView(b);
        LinearLayout.LayoutParams lp = new LinearLayout.LayoutParams(
                LinearLayout.LayoutParams.MATCH_PARENT, LinearLayout.LayoutParams.WRAP_CONTENT);
        lp.bottomMargin = Util.dp(ctx, 8);
        box.setLayoutParams(lp);
        list.addView(box);
        scrollBottom();
    }

    /**
     * 首屏能力面板：每行 = {图标, 名称, 状态文字, "1" 就绪 / "0" 缺件}，点一行跳到对应设置页。
     * 状态由调用方按真实文件与运行时现算，这里只负责画。
     */
    public void capabilityPanel(String title, java.util.List<String[]> rows, java.util.List<Runnable> acts) {
        LinearLayout box = new LinearLayout(ctx);
        box.setOrientation(LinearLayout.VERTICAL);
        box.setPadding(Util.dp(ctx, 13), Util.dp(ctx, 12), Util.dp(ctx, 13), Util.dp(ctx, 8));
        GradientDrawable g = round(getResources().getColor(R.color.card), 14);
        g.setStroke(Util.dp(ctx, 1), getResources().getColor(R.color.cardAlt));
        box.setBackground(g);

        TextView t = new TextView(ctx);
        t.setText(title);
        t.setTextSize(15f);
        t.setTypeface(android.graphics.Typeface.DEFAULT_BOLD);
        t.setTextColor(getResources().getColor(R.color.text));
        box.addView(t);

        TextView hint = new TextView(ctx);
        hint.setText("按这台手机此刻的文件与内存现算，不是写死的。缺哪项就点哪行去补。");
        hint.setTextSize(11.5f);
        hint.setTextColor(getResources().getColor(R.color.sub));
        hint.setPadding(0, Util.dp(ctx, 3), 0, Util.dp(ctx, 4));
        box.addView(hint);

        for (int i = 0; i < rows.size(); i++) {
            final String[] r = rows.get(i);
            final boolean ok = "1".equals(r[3]);
            LinearLayout row = new LinearLayout(ctx);
            row.setOrientation(LinearLayout.HORIZONTAL);
            row.setGravity(android.view.Gravity.CENTER_VERTICAL);
            row.setPadding(0, Util.dp(ctx, 7), 0, Util.dp(ctx, 7));

            TextView ic = new TextView(ctx);
            ic.setText(r[0]);
            ic.setTextSize(15f);
            ic.setWidth(Util.dp(ctx, 30));
            row.addView(ic);

            LinearLayout mid = new LinearLayout(ctx);
            mid.setOrientation(LinearLayout.VERTICAL);
            mid.setLayoutParams(new LinearLayout.LayoutParams(0,
                    LinearLayout.LayoutParams.WRAP_CONTENT, 1f));

            TextView nm = new TextView(ctx);
            nm.setText(r[1]);
            nm.setTextSize(13f);
            nm.setTextColor(getResources().getColor(ok ? R.color.text : R.color.sub));
            mid.addView(nm);

            TextView st = new TextView(ctx);
            st.setText(r[2]);
            st.setTextSize(11.5f);
            st.setTextColor(getResources().getColor(ok ? R.color.ok : R.color.danger));
            mid.addView(st);
            row.addView(mid);

            TextView go = new TextView(ctx);
            go.setText("›");
            go.setTextSize(16f);
            go.setTextColor(getResources().getColor(R.color.sub));
            row.addView(go);

            if (acts != null && i < acts.size() && acts.get(i) != null) {
                final Runnable act = acts.get(i);
                row.setOnClickListener(new OnClickListener() {
                    @Override
                    public void onClick(View v) {
                        act.run();
                    }
                });
            }
            box.addView(row);
        }

        LinearLayout.LayoutParams lp = new LinearLayout.LayoutParams(
                LinearLayout.LayoutParams.MATCH_PARENT, LinearLayout.LayoutParams.WRAP_CONTENT);
        lp.bottomMargin = Util.dp(ctx, 8);
        box.setLayoutParams(lp);
        list.addView(box);
        scrollBottom();
    }

    public void errorText(String text) {
        TextView tv = new TextView(ctx);
        tv.setText(text);
        tv.setTextColor(getResources().getColor(R.color.danger));
        tv.setTextSize(13f);
        tv.setPadding(Util.dp(ctx, 10), Util.dp(ctx, 8), Util.dp(ctx, 10), Util.dp(ctx, 8));
        tv.setBackground(round(getResources().getColor(R.color.card), 10));
        LinearLayout.LayoutParams lp = new LinearLayout.LayoutParams(
                LinearLayout.LayoutParams.MATCH_PARENT, LinearLayout.LayoutParams.WRAP_CONTENT);
        lp.bottomMargin = Util.dp(ctx, 8);
        tv.setLayoutParams(lp);
        list.addView(tv);
        scrollBottom();
    }

    public void restore(List<Agent.Msg> history) {
        list.removeAllViews();
        for (Agent.Msg m : history) {
            if ("user".equals(m.role)) {
                appendUser(m.text);
            } else if ("assistant".equals(m.role)) {
                stamp(m.ts);
                MarkdownView mv = new MarkdownView(ctx);
                mv.setLinkHandler(new MarkdownView.LinkHandler() {
                    @Override
                    public void onLink(String url) {
                        if (host != null) host.openUrl(url);
                    }
                });
                mv.render(TextKit.stripScaffold(m.text));
                list.addView(mv);
            } else if ("tool".equals(m.role)) {
                note("· " + Util.truncate(m.text.replace("\n", " "), 120));
            }
        }
        scrollBottom();
    }

    public void clear() {
        list.removeAllViews();
        streamView = null;
    }

    private void scrollBottom() {
        if (!stickBottom) return;
        ui.post(new Runnable() {
            @Override
            public void run() {
                scroll.fullScroll(View.FOCUS_DOWN);
            }
        });
    }

    public void setBusy(final boolean busy) {
        ui.post(new Runnable() {
            @Override
            public void run() {
                sendBtn.setAlpha(busy ? 0.5f : 1f);
                stopChip.setVisibility(busy ? VISIBLE : GONE);
            }
        });
    }

    // ------------------------------------------------------- Agent.Listener

    @Override
    public void onAssistantStart() {
        ui.post(new Runnable() {
            @Override
            public void run() {
                // 上一轮如果没走 finishStream（比如自检命令漏了收尾），这里先把残留块收掉，
                // 否则新一轮会复用它，文字就出现在这轮问题上面了。
                if (streamView != null) {
                    String leftover = streamView.getText() == null ? "" : streamView.getText().toString();
                    // 残留的只是草稿，不要当正式答案落盘
                    if (leftover.trim().length() > 0) keepDraftNote(leftover);
                    list.removeView(streamView);
                    streamView = null;
                }
                streaming = true;
                lastStreamText = "";
                lastStreamUi = 0L;
                stickBottom = true;
                showStream("");
            }
        });
    }

    @Override
    public void onAssistantDelta(final String full) {
        lastStreamText = full == null ? "" : full;
        final long now = System.currentTimeMillis();
        // 每个 token 都重建 UI + 滚到底 = 肉眼可见的跳动。合并成约 10fps 的刷新。
        if (now - lastStreamUi < 100) return;
        lastStreamUi = now;
        ui.post(new Runnable() {
            @Override
            public void run() {
                if (streaming) showStream(TextKit.streamView(lastStreamText));
            }
        });
    }

    @Override
    public void onAssistantDone(final String full) {
        ui.post(new Runnable() {
            @Override
            public void run() {
                streaming = false;
                lastStreamText = "";
                stickBottom = true;
                finishStream(full);
                // 读完就念：设置里开着 TTS 才念，且只念最终答案
                if (host != null && full != null && full.trim().length() > 0) {
                    host.speakAnswer(full);
                }
            }
        });
    }

    @Override
    public void onAssistantDrop() {
        ui.post(new Runnable() {
            @Override
            public void run() {
                streaming = false;
                lastStreamText = "";
                // 以前这里直接把整块删掉，用户看到的就是「答案凭空消失，只剩一条过程提示」。
                // 现在把草稿压成一条可追溯的提示，再清掉流式块：内容不会凭空没了，也不会重复占一屏。
                if (streamView != null) {
                    String draft = streamView.getText() == null ? "" : streamView.getText().toString();
                    if (draft.trim().length() > 0) keepDraftNote(draft);
                    list.removeView(streamView);
                    streamView = null;
                }
            }
        });
    }

    /** 未采用的草稿压成一条短提示，保留可追溯性，避免整段答案凭空消失。 */
    private void keepDraftNote(String draft) {
        // 流式块里混着「⏳ 模型正在工作…」这类状态字样，不能把它当成草稿内容抄进记录，
        // 否则历史里会留下一条假的「模型正在工作」，看着像还在跑。
        String one = draft.replace("⏳", "").replace("模型正在工作…", "").replace("模型正在工作", "")
                .replaceAll("\\s+", " ").trim();
        // 只是工具命令（<<RESEARCH: …>>）就别伪装成「草稿答案」，后面的研究进度已经说明它在干什么
        if (one.contains("<<")) return;
        // 清掉状态字样后只剩几个字，说明这本来就没有内容，不必记一条
        if (one.length() < 8) return;
        if (one.length() > 220) one = one.substring(0, 220) + "…";
        note("📝 这一版草稿没被采用（正在按核对结果重写）：" + one);
    }

    @Override
    public void onNote(final String text) {
        ui.post(new Runnable() {
            @Override
            public void run() {
                note(text);
            }
        });
    }

    @Override
    public void onError(final String err) {
        ui.post(new Runnable() {
            @Override
            public void run() {
                streaming = false;
                if (streamView != null) {
                    list.removeView(streamView);
                    streamView = null;
                }
                errorText(err);
            }
        });
    }

    @Override
    public void onBusy(final boolean busy) {
        ui.post(new Runnable() {
            @Override
            public void run() {
                setBusy(busy);
            }
        });
    }

    @Override
    public void onStatus(final String status) {
        // 由 MainActivity 统一展示状态；这里可能来自推理线程，必须切回主线程
        ui.post(new Runnable() {
            @Override
            public void run() {
                if (statusListener != null) statusListener.onStatus(status);
            }
        });
    }

    public interface StatusListener {
        void onStatus(String s);
    }

    private StatusListener statusListener;

    public void setStatusListener(StatusListener l) {
        statusListener = l;
    }
}