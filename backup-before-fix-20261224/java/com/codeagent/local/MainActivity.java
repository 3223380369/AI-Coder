package com.codeagent.local;

import android.app.Activity;
import android.app.AlertDialog;
import android.content.Intent;
import android.graphics.Bitmap;
import android.graphics.BitmapFactory;
import android.graphics.Color;
import android.graphics.Typeface;
import android.graphics.drawable.GradientDrawable;
import android.net.Uri;
import android.os.Build;
import android.os.Bundle;
import android.view.View;
import android.view.Window;
import android.view.WindowInsets;
import android.view.WindowManager;
import android.widget.FrameLayout;
import android.widget.LinearLayout;
import android.widget.ScrollView;
import android.widget.TextView;
import android.widget.Toast;

import org.json.JSONArray;

import java.io.File;
import java.io.FileOutputStream;
import java.io.InputStream;
import java.io.OutputStream;
import java.util.List;

public class MainActivity extends Activity implements ChatView.Host, EditorView.Host,
        BrowserView.Host, SettingsView.Host {

    /** 当前界面实例：网页渲染要挂在窗口上才能可靠出画面，工具通过它拿界面。 */
    public static volatile MainActivity cur;

    private static final int REQ_GGUF = 2001;
    private static final int REQ_MMPROJ = 2002;
    private static final int REQ_ATTACH = 2003;
    private static final int REQ_ASR = 2004;
    private static final int REQ_AUDIO_MP = 2005;
    private static final int REQ_DOCS = 2006;
    private static final int REQ_SUB = 2007;
    private String pendingSubRole = "";
    /** true 表示当前模型是「为 API 加载的」：空闲时可以卸，不影响 App 内对话的下一次加载。 */
    private volatile boolean httpLoadedOnly = false;
    private static final int REQ_MIC = 3001;
    private static final int REQ_BK_EXPORT = 3101;
    private static final int REQ_BK_IMPORT = 3102;
    /** 相册选图（选完直接当附件进对话）。 */
    private static final int REQ_GALLERY = 3103;
    /** 拍照（输出写进本应用自己的缓存文件，再由附件链路读进来）。 */
    private static final int REQ_CAMERA = 3104;
    /** 拍照取字入库：拍完不走对话，直接取字落成文档再重建索引。 */
    private static final int REQ_CAM_INGEST = 3105;
    private static final int REQ_CAM_PERM = 3002;
    /**
     * 通知权限单独一个号。以前它和相机权限共用 3002：安卓 13 以上首次启动同意通知后，
     * 回调会被当成「相机权限给了」直接去开相机，属于必须修掉的串号问题。
     */
    private static final int REQ_NOTIF_PERM = 3003;
    /** 拍照待写入的目标 Uri，相机回传结果后按它读图。 */
    private Uri pendingCameraUri;
    /** 免按键语音：一直在听，说完自动断句、自动发问、念完自动再听。 */
    private volatile boolean handsFree = false;
    /** 正在等模型回答的那一轮，回答完才允许重新开听，避免边说话边把答案盖掉。 */
    private volatile boolean handsFreeWaiting = false;

    private Prefs prefs;
    private LlmEngine engine;
    private Workspace ws;
    private Agent agent;

    private ChatView chat;
    private EditorView editor;
    private BrowserView browser;
    private AdBlock adBlock;
    private SettingsView settings;
    /** 多会话：每个会话一份文件，互不串历史，可单独删除。 */
    private SessionStore sessions;
    private String sessionId = "";

    // 音频：录音器 + 本地转写（whisper）+ 系统朗读
    private Recorder recorder;
    private final WhisperEngine asr = new WhisperEngine();
    private Tts tts;
    private String asrLoadedPath = "";
    /** 全双工监听：朗读时也开着麦，用户开口就打断朗读。 */
    private Duplex duplex;

    private FrameLayout content;
    private TextView statusView;
    private TextView[] tabs = new TextView[4];
    private int tab = 0;
    private String loadedPath = "";

    // 空闲自动卸载：长时间不推理就把模型和 KV 缓存放掉，8G 机器不容易被系统杀掉
    private android.os.Handler idleHandler;
    private long lastInferAt = 0;
    private long lastIdleCheck = 0;
    private int lastSavedCount = -1;
    /** 只有用户主动点「新建」时才允许把空历史写回 chat.json。 */
    private boolean forceSaveEmpty = false;

    /** 会话界面（列表 / 切换 / 新建 / 删除）。逻辑在 SessionUi，这里只做转发与状态接线。 */
    private SessionUi sessionUi;

    /** 本机接口服务。逻辑在 LocalApi，这里只做状态接线。 */
    private LocalApi localApi;

    private LocalApi localApi() {
        if (localApi == null) {
            localApi = new LocalApi(this, new LocalApi.Host() {
                @Override
                public Agent agent() {
                    return agent;
                }

                @Override
                public LlmEngine engine() {
                    return engine;
                }

                @Override
                public Prefs prefs() {
                    return prefs;
                }

                @Override
                public String loadedPath() {
                    return loadedPath;
                }

                @Override
                public void loadedPath(String p) {
                    loadedPath = p;
                }

                @Override
                public boolean httpLoadedOnly() {
                    return httpLoadedOnly;
                }

                @Override
                public void httpLoadedOnly(boolean b) {
                    httpLoadedOnly = b;
                }

                @Override
                public void setHttpStatus(String s) {
                    if (settings != null) settings.setHttpStatus(s);
                }

                @Override
                public void statusChanged() {
                    updateStatus();
                }
            });
        }
        return localApi;
    }

    /** 日志与数据清理。逻辑在 DataOps，这里只做转发。 */
    private DataOps dataOps;

    private DataOps dataOps() {
        if (dataOps == null) {
            dataOps = new DataOps(this, new DataOps.Host() {
                @Override
                public File filesDir() {
                    return getFilesDir();
                }

                @Override
                public Workspace ws() {
                    return ws;
                }

                @Override
                public EditorView editor() {
                    return editor;
                }

                @Override
                public ChatView chat() {
                    return chat;
                }

                @Override
                public Agent agent() {
                    return agent;
                }

                @Override
                public SessionStore sessions() {
                    return sessions;
                }

                @Override
                public String currentId() {
                    return sessionId;
                }

                @Override
                public void useId(String id) {
                    sessionId = id;
                }

                @Override
                public void saveChat() {
                    MainActivity.this.saveChat();
                }

                @Override
                public void forceEmpty(boolean on) {
                    forceSaveEmpty = on;
                }

                @Override
                public void toast(String s) {
                    Toast.makeText(MainActivity.this, s, Toast.LENGTH_SHORT).show();
                }
            });
        }
        return dataOps;
    }

    private SessionUi sessionsUi() {
        if (sessionUi == null) {
            sessionUi = new SessionUi(this, new SessionUi.Host() {
                @Override
                public SessionStore store() {
                    return sessions;
                }

                @Override
                public Agent agent() {
                    return agent;
                }

                @Override
                public ChatView chat() {
                    return chat;
                }

                @Override
                public String currentId() {
                    return sessionId;
                }

                @Override
                public void useId(String id) {
                    sessionId = id;
                }

                @Override
                public boolean forceEmpty() {
                    return forceSaveEmpty;
                }

                @Override
                public void forceEmpty(boolean on) {
                    forceSaveEmpty = on;
                }

                @Override
                public void toast(String s) {
                    Toast.makeText(MainActivity.this, s, Toast.LENGTH_SHORT).show();
                }
            });
        }
        return sessionUi;
    }

    @Override
    protected void onCreate(Bundle savedInstanceState) {
        App.boot("MainActivity.onCreate enter");
        super.onCreate(savedInstanceState);
        cur = this;
        App.boot("super done");
        installCrashLogger();
        setContentView(R.layout.activity_main);
        App.boot("setContentView ok");
        setupEdgeToEdge();
        App.boot("edgeToEdge ok");
        if (Build.VERSION.SDK_INT >= 33
                && checkSelfPermission(android.Manifest.permission.POST_NOTIFICATIONS)
                != android.content.pm.PackageManager.PERMISSION_GRANTED) {
            try {
                requestPermissions(new String[]{android.Manifest.permission.POST_NOTIFICATIONS}, REQ_NOTIF_PERM);
            } catch (Throwable ignored) {
            }
        }

        prefs = new Prefs(this);
        // 百度/搜狗移动页已判定不可用（解析 0 条），旧配置自动迁到 360，避免开局空搜
        String oldEngine = prefs.engineName();
        if ("baidu".equals(oldEngine) || "sogou".equals(oldEngine)) {
            prefs.setStr(Prefs.K_ENGINE, "so360");
            App.append("debug_pipeline.txt", "[搜索] 旧引擎 " + oldEngine + " 已迁到 so360");
        }
        // 代理先于一切网络动作生效（Clash 本地口就是 127.0.0.1:7890）
        Util.configureProxy(prefs.str(Prefs.K_PROXY, ""));
        // 只在首次启动按内存给一套初始值；之后完全以设置页里用户填的数为准，绝不再启动时覆盖。
        try {
            if (prefs.autoTune() && !prefs.b("tuned_once", false)) {
                prefs.applyAutoTune(new DeviceProfile(this));
                prefs.setB("tuned_once", true);
            }
        } catch (Throwable ignored) {
        }
        engine = new LlmEngine();
        ws = new Workspace(this);
        App.boot("core objects ok");

        content = findViewById(R.id.content);
        statusView = findViewById(R.id.topStatus);
        tabs[0] = findViewById(R.id.tab0);
        tabs[1] = findViewById(R.id.tab1);
        tabs[2] = findViewById(R.id.tab2);
        tabs[3] = findViewById(R.id.tab3);

        browser = new BrowserView(this, this);
        App.boot("browser ok");
        adBlock = new AdBlock(this);
        Tuning tune = new Tuning(prefs, new DeviceProfile(this));
        App.boot("tuning ok");
        adBlock.setLimits(tune.adRules(), 60);
        browser.controller().setPurify(adBlock, prefs.purify(), prefs.purifyStrict());
        browser.controller().setBusyListener(new BrowserController.BusyListener() {
            @Override
            public void onBusy(boolean busy, String url) {
                browser.setSilent(busy, url);
                if (statusView == null) return;
                if (busy) {
                    statusView.setText("🌐 读取 " + shortHost(url));
                } else {
                    statusView.setText(agent != null && agent.isBusy() ? "工作中…" : quickStatus());
                }
            }
        });
        agent = new Agent(this, prefs, engine, browser.controller(), ws);
        App.boot("agent ok");
        chat = new ChatView(this, agent, this);
        App.boot("chat ok");
        editor = new EditorView(this, ws, this);
        App.boot("editor ok");
        settings = new SettingsView(this, prefs, this);
        App.boot("settings ok");
        // 多会话存档：老 chat.json 会在第一次启动时迁成第一个会话
        sessions = new SessionStore(this);
        App.boot("sessions ok");
        sessionId = sessions.currentId();
        if (sessionId.length() == 0) sessionId = sessions.create();
        syncHttpServer();
        App.boot("http ok");

        recorder = new Recorder();
        duplex = new Duplex();
        tts = new Tts(this, new Tts.State() {
            @Override
            public void onTtsReady(boolean ok, String engineInfo) {
                if (settings != null) settings.setTtsInfo((ok ? "可用 · " : "不可用 · ") + engineInfo);
            }
        });
        tts.setRate(prefs.ttsRate());
        tts.setMaxChars(prefs.ttsMaxChars());
        // 一段话念完就接着听：免按键对话的闭环靠这一下接上
        tts.setOnDone(new Tts.OnDone() {
            @Override
            public void onSpeakDone() {
                // 念完了，先把全双工监听收掉，再开下一轮，免得两条采集中间抢麦克风
                if (duplex != null) duplex.stop();
                // 这一轮是被用户打断的：录音已经在跑了，别再开一轮
                if (bargeInHappened) {
                    bargeInHappened = false;
                    return;
                }
                if (handsFree) beginHandsFreeRound();
            }
        });

        agent.setListener(chat);
        chat.setStatusListener(new ChatView.StatusListener() {
            @Override
            public void onStatus(final String s) {
                statusView.post(new Runnable() {
                    @Override
                    public void run() {
                        statusView.setText(s);
                    }
                });
            }
        });

        // 浏览器放最底层且始终 VISIBLE：WebView 只有在真正布局后才会执行 JS，
        // AI 的联网搜索依赖这一点，其他页面用不透明背景盖住它。
        FrameLayout.LayoutParams full = new FrameLayout.LayoutParams(
                FrameLayout.LayoutParams.MATCH_PARENT, FrameLayout.LayoutParams.MATCH_PARENT);
        content.addView(browser, full);
        content.addView(chat, new FrameLayout.LayoutParams(
                FrameLayout.LayoutParams.MATCH_PARENT, FrameLayout.LayoutParams.MATCH_PARENT));
        content.addView(editor, new FrameLayout.LayoutParams(
                FrameLayout.LayoutParams.MATCH_PARENT, FrameLayout.LayoutParams.MATCH_PARENT));
        content.addView(settings, new FrameLayout.LayoutParams(
                FrameLayout.LayoutParams.MATCH_PARENT, FrameLayout.LayoutParams.MATCH_PARENT));

        for (int i = 0; i < 4; i++) {
            final int idx = i;
            tabs[i].setOnClickListener(new View.OnClickListener() {
                @Override
                public void onClick(View v) {
                    switchTab(idx);
                }
            });
        }

        findViewById(R.id.btnNewChat).setOnClickListener(new View.OnClickListener() {
            @Override
            public void onClick(View v) {
                newSession();
            }
        });
        findViewById(R.id.btnSessions).setOnClickListener(new View.OnClickListener() {
            @Override
            public void onClick(View v) {
                showSessions();
            }
        });

        restoreChat();
        App.boot("restore ok");
        lastSavedCount = agent.history().size();
        switchTab(0);
        App.boot("switchTab ok");
        updateStatus();
        startIdleWatch();

        content.getViewTreeObserver().addOnGlobalLayoutListener(
                new android.view.ViewTreeObserver.OnGlobalLayoutListener() {
                    @Override
                    public void onGlobalLayout() {
                        App.boot("first frame");
                        try {
                            content.getViewTreeObserver().removeOnGlobalLayoutListener(this);
                        } catch (Throwable ignored) {
                        }
                    }
                });
        App.boot("onCreate done");

        if (agent.history().isEmpty()) {
            String mp = prefs.modelPath();
            if (prefs.isLocal() && !mp.isEmpty() && new java.io.File(mp).isFile()) {
                String nm = new java.io.File(mp).getName().replace(".gguf", "");
                chat.note("👋 本地模型已就绪：" + nm + "。直接说需求就行——写代码、查资料、改文件都可以；"
                        + "要换模型或调参数去「设置 → 模型与推理」。");
            } else if (!prefs.isLocal()) {
                chat.note("👋 当前走云端 API（" + prefs.str(Prefs.K_RMODEL, "deepseek-chat")
                        + "）。直接说需求即可；想改成本地 GGUF 去「设置 → 模型与推理」。");
            } else {
                chat.note("👋 欢迎使用 AI 码匠。第一步：到「设置 → 模型与推理」下载或导入一个 GGUF 模型，"
                        + "回来就能在机内推理、联网查资料、直接改文件了。");
            }
            if (!LlmEngine.NATIVE_OK) {
                chat.errorText("警告：当前设备的 CPU 架构不在打包范围内（仅提供 arm64-v8a），本地推理不可用。");
            }
        }
        // 从别的应用「分享」进来：开机即接住（点通知栏以外的入口也会走到这里）
        handleShareIntent(getIntent());
        handleWidgetIntent(getIntent());
    }

    @Override
    protected void onNewIntent(Intent intent) {
        super.onNewIntent(intent);
        setIntent(intent);
        handleShareIntent(intent);
        handleWidgetIntent(intent);
    }

    /**
     * 桌面小组件和早报通知点进来的入口。
     * focus = 直接聚焦输入框；brief = 用设置里的主题跑一遍早报。没设置 extra 就只进对话。
     */
    private void handleWidgetIntent(Intent it) {
        if (it == null) return;
        String what = it.getStringExtra("widget");
        if (what == null || what.length() == 0) return;
        switchTab(0);
        if ("focus".equals(what)) {
            it.removeExtra("widget");
            try {
                chat.input().requestFocus();
            } catch (Throwable ignored) {
            }
            return;
        }
        if ("brief".equals(what)) {
            it.removeExtra("widget");
            String topic = prefs.str(WidgetBrief.K_TOPIC, "").trim();
            if (topic.length() == 0) topic = "今天值得关注的科技与 AI 消息";
            String q = "帮我做一个今日早报，主题：" + topic
                    + "。要求：该联网就去查最新的（每条关键结论带上来源），查不到就直说没查到、不要编；"
                    + "然后输出三部分——一、最值得看的 3—5 条，每条一句话说清是什么、为什么重要；"
                    + "二、对我可能的影响或可动手的事；三、明天要跟进的。";
            chat.prefill(q);
            chat.submit();
        }
    }

    /**
     * 接住别的应用分享过来的东西：文字填进输入框，图片/文件当附件挂上（音视频照样走本地转写与抽帧）。
     * 一次分享多张时只接第一张，并把「一共几项、这次接了哪一项」说清楚，不假装全接了。
     */
    private void handleShareIntent(Intent it) {
        if (it == null) return;
        String action = it.getAction();
        if (!Intent.ACTION_SEND.equals(action) && !Intent.ACTION_SEND_MULTIPLE.equals(action)) return;
        switchTab(0);
        CharSequence cs = null;
        try {
            cs = it.getCharSequenceExtra(Intent.EXTRA_TEXT);
        } catch (Throwable ignored) {
        }
        String text = cs == null ? "" : cs.toString();
        Uri stream = null;
        int count = 0;
        try {
            if (Intent.ACTION_SEND_MULTIPLE.equals(action)) {
                java.util.ArrayList<Uri> arr = it.getParcelableArrayListExtra(Intent.EXTRA_STREAM);
                if (arr != null) {
                    count = arr.size();
                    if (!arr.isEmpty()) stream = arr.get(0);
                }
            } else {
                stream = it.getParcelableExtra(Intent.EXTRA_STREAM);
                if (stream != null) count = 1;
            }
        } catch (Throwable ignored) {
        }
        if (stream != null) {
            attachFile(stream);
            chat.note(count > 1
                    ? "📥 收到分享的 " + count + " 项内容，这次先接第一条；其余可以再从相册或文件里选。"
                    : "📥 收到分享内容，正在读取…");
            return;
        }
        if (text.trim().length() > 0) {
            chat.prefill(text.trim());
            chat.note("📥 已把分享来的文字填进对话框，确认后发送");
            return;
        }
        Toast.makeText(this, "这条分享里没有可用的文字或文件", Toast.LENGTH_SHORT).show();
    }

    /**
     * 空闲自动卸载：每 30 秒看一眼，只要「没在推理」且已经空闲超过设定分钟数，就放掉模型。
     * 参考公开项目的 idle unload：手机挂后台久了，2～3G 的常驻内存很容易被系统拿去用，
     * 下次提问重新加载比被杀掉整个进程划算。阈值/开关都在设置页，不写死。
     */
    private void startIdleWatch() {
        if (idleHandler == null) idleHandler = new android.os.Handler(android.os.Looper.getMainLooper());
        lastInferAt = System.currentTimeMillis();
        idleHandler.postDelayed(new Runnable() {
            @Override
            public void run() {
                try {
                    // 免按键兜底：回答报错或朗读没走完时，别把耳朵一直关着
                    if (handsFree && handsFreeWaiting && agent != null && !agent.isBusy()
                            && !chat.isRecording() && (tts == null || !tts.isSpeaking())) {
                        beginHandsFreeRound();
                    }
                    // 会话落盘：以前只在 onPause 写，用户强行划掉 App 就丢历史。
                    // 这里盯住 message 数量的变化，一有新增就写一次（原子写 + 备份）。
                    int n = agent.history().size();
                    if (n != lastSavedCount) {
                        saveChat();
                        lastSavedCount = n;
                    }
                    if (agent != null && agent.isBusy()) {
                        lastInferAt = System.currentTimeMillis();
                    } else if (TaskService.isRunning() && !hasWindowFocus()) {
                        // 任务在后台跑完了：服务没有存在意义，立刻撤掉通知
                        TaskService.stop(MainActivity.this);
                        App.append("debug_pipeline.txt", "[前台服务] 停止（任务已结束）");
                    } else if (System.currentTimeMillis() - lastIdleCheck > 30000) {
                        lastIdleCheck = System.currentTimeMillis();
                        if (engine != null && engine.isLoaded()
                                && prefs.b("idle_unload", true)
                                && !httpLoadedOnly) { // 为 API 加载的那份交给 HTTP 看门狗，避免两处抢着卸
                            int min = Math.max(1, Math.min(60, prefs.i("idle_min", 5)));
                            long idle = System.currentTimeMillis() - lastInferAt;
                            if (idle > min * 60000L) {
                                engine.unload();
                                loadedPath = "";
                                updateStatus();
                                settings.rebuildInfo();
                                chat.note("💤 已空闲 " + (idle / 60000L) + " 分钟，模型已卸载释放内存；"
                                        + "下次提问会自动重新加载");
                                App.append("debug_pipeline.txt", "[空闲卸载] idle=" + (idle / 1000) + "s");
                            }
                        }
                    }
                } catch (Throwable ignored) {
                } finally {
                    if (idleHandler != null) idleHandler.postDelayed(this, 3000);
                }
            }
        }, 3000);
    }

    private void updateStatus() {
        if (agent.isBusy()) return;
        if (prefs.isLocal()) {
            statusView.setText(modelChip());
        } else {
            statusView.setText("云端 · " + prefs.str(Prefs.K_RMODEL, "deepseek-chat"));
        }
    }

    private void switchTab(int i) {
        tab = i;
        chat.setVisibility(i == 0 ? View.VISIBLE : View.GONE);
        editor.setVisibility(i == 1 ? View.VISIBLE : View.GONE);
        settings.setVisibility(i == 3 ? View.VISIBLE : View.GONE);
        // 浏览器始终可见（在底层），TAB2 时上面没有遮挡；
        // 但非 TAB2 时必须让出焦点，否则隐藏的地址栏会抢走输入法焦点。
        if (browser != null) browser.setActive(i == 2);
        for (int k = 0; k < 4; k++) {
            tabs[k].setTextColor(getResources().getColor(k == i ? R.color.accent : R.color.sub));
            tabs[k].setTypeface(k == i ? Typeface.DEFAULT_BOLD : Typeface.DEFAULT);
            tabs[k].setBackground(k == i ? tabPill() : null);
        }
        if (i == 1) editor.refreshFilesOnly();
        if (i == 3) settings.rebuildInfo();
        statusView.setText(agent.isBusy() ? "工作中…" : quickStatus());
    }

    /** 选中态胶囊背景，让底部导航有明确焦点。 */
    private GradientDrawable tabPill() {
        GradientDrawable g = new GradientDrawable();
        g.setColor(getResources().getColor(R.color.accentDim));
        g.setCornerRadius(Util.dp(this, 16));
        return g;
    }

    private String shortHost(String url) {
        return Util.siteOf(url);
    }

    /** 把未捕获异常写到外部私有目录，方便复查（真机 logcat 常被厂商屏蔽）。 */
    private void installCrashLogger() {
        final Thread.UncaughtExceptionHandler prev = Thread.getDefaultUncaughtExceptionHandler();
        Thread.setDefaultUncaughtExceptionHandler(new Thread.UncaughtExceptionHandler() {
            @Override
            public void uncaughtException(Thread t, Throwable e) {
                try {
                    File dir = getExternalFilesDir(null);
                    if (dir == null) dir = getFilesDir();
                    File f = new File(dir, "crash.txt");
                    java.io.PrintWriter pw = new java.io.PrintWriter(new FileOutputStream(f, true));
                    pw.println("=== " + new java.util.Date() + " thread=" + t.getName());
                    e.printStackTrace(pw);
                    pw.println();
                    pw.close();
                } catch (Throwable ignored) {
                }
                if (prev != null) {
                    prev.uncaughtException(t, e);
                } else {
                    android.os.Process.killProcess(android.os.Process.myPid());
                    System.exit(10);
                }
            }
        });
    }

    /** 安卓 15+ 强制边到边，这里手动接管系统栏与刘海内边距，兼容到 API 24。 */
    private void setupEdgeToEdge() {
        Window w = getWindow();
        if (Build.VERSION.SDK_INT >= 30) {
            w.setDecorFitsSystemWindows(false);
        } else {
            w.getDecorView().setSystemUiVisibility(View.SYSTEM_UI_FLAG_LAYOUT_STABLE
                    | View.SYSTEM_UI_FLAG_LAYOUT_FULLSCREEN
                    | View.SYSTEM_UI_FLAG_LAYOUT_HIDE_NAVIGATION);
        }
        w.setStatusBarColor(Color.TRANSPARENT);
        w.setNavigationBarColor(getResources().getColor(R.color.bgTop));
        // 老系统拿不到键盘内边距（Type.ime 要 API 30），退回让系统自己缩放窗口，免得键盘压住输入框。
        if (Build.VERSION.SDK_INT < 30) {
            w.setSoftInputMode(WindowManager.LayoutParams.SOFT_INPUT_ADJUST_RESIZE);
        }
        if (Build.VERSION.SDK_INT >= 23) {
            w.getDecorView().setSystemUiVisibility(
                    w.getDecorView().getSystemUiVisibility() | View.SYSTEM_UI_FLAG_LIGHT_STATUS_BAR);
        }
        final View root = findViewById(R.id.root);
        final View navBar = findViewById(R.id.navBar);
        final int navBase = Util.dp(this, 7);
        root.setOnApplyWindowInsetsListener(new View.OnApplyWindowInsetsListener() {
            @Override
            public WindowInsets onApplyWindowInsets(View v, WindowInsets insets) {
                int top = 0, barsBottom = 0, left = 0, right = 0, imeH = 0;
                if (Build.VERSION.SDK_INT >= 30) {
                    android.graphics.Insets b = insets.getInsets(
                            WindowInsets.Type.systemBars() | WindowInsets.Type.displayCutout());
                    top = b.top;
                    left = b.left;
                    right = b.right;
                    barsBottom = b.bottom;
                    imeH = insets.getInsets(WindowInsets.Type.ime()).bottom;
                } else {
                    top = insets.getSystemWindowInsetTop();
                    barsBottom = insets.getSystemWindowInsetBottom();
                    left = insets.getSystemWindowInsetLeft();
                    right = insets.getSystemWindowInsetRight();
                }
                // 顶部再上提 7.5dp：让「AI 码匠」这一行顶部落在 y=120 附近，第二行（首条消息）也随之上移。
                int lift = Util.dp(MainActivity.this, 7.5f);
                if (top > lift) top -= lift;
                // 左右让开刘海/挖孔，但不留背景空档（留白处仍是本页底色，视觉上是铺满的）。
                // 底部只让开键盘：没键盘时内容一直铺到屏幕最下沿，导航条的安全距离交给下面的 tab 栏自己留。
                v.setPadding(left, top, right, imeH);
                if (navBar != null) {
                    // 键盘弹起时 tab 栏已经被整体抬到键盘上方，不再额外叠系统导航条的高度，免得中间空一条。
                    int padBottom = imeH > 0 ? navBase : barsBottom + navBase;
                    navBar.setPadding(navBar.getPaddingLeft(), navBar.getPaddingTop(),
                            navBar.getPaddingRight(), padBottom);
                }
                return insets;
            }
        });
    }

    private String quickStatus() {
        if (prefs.isLocal()) return modelChip();
        return "云端模式";
    }

    /** 常驻显示「模型在不在跑」：未加载/加载中/已就绪 + 上下文 + 线程 + 代理，一眼能看出来。 */
    private String modelChip() {
        String p = prefs.modelPath();
        if (p == null || p.length() == 0) return "未配置模型";
        String n = new File(p).getName();
        if (n.toLowerCase(java.util.Locale.US).endsWith(".gguf")) n = n.substring(0, n.length() - 5);
        if (n.length() > 20) n = n.substring(0, 20) + "…";
        if (agent != null && agent.isBusy()) return "🧠 " + n + " · 推理中…";
        if (engine.isLoaded()) {
            String s = "🧠 " + n + " · 已就绪 · ctx " + prefs.i(Prefs.K_CTX, Prefs.DEF_CTX)
                    + " · " + prefs.i(Prefs.K_THREADS, 6) + " 线程";
            return Util.proxyOn() ? s + " · 代理" : s;
        }
        return "🧠 " + n + " · 待加载（发一句话就会加载）";
    }

    // ------------------------------------------------------------ ChatView.Host

    @Override
    public void openUrl(String url) {
        switchTab(2);
        browser.loadUrl(url);
    }

    // ---------------------------------------------------------- EditorView.Host

    @Override
    public void askAgent(String prompt) {
        switchTab(0);
        chat.prefill(prompt);
        Toast.makeText(this, "已填入对话框，确认后发送", Toast.LENGTH_SHORT).show();
    }

    // --------------------------------------------------------- BrowserView.Host

    @Override
    public void askAgentWithContext(final String prompt) {
        runOnUiThread(new Runnable() {
            @Override
            public void run() {
                switchTab(0);
                chat.prefill(prompt);
                Toast.makeText(MainActivity.this, "已把网页正文填入对话框", Toast.LENGTH_SHORT).show();
            }
        });
    }

    @Override
    public void showStatus(final String s) {
        runOnUiThread(new Runnable() {
            @Override
            public void run() {
                statusView.setText(s);
            }
        });
    }

    // -------------------------------------------------------- SettingsView.Host

    /** 申请相机权限时先记下「拍完要走哪条路」：拍照问图，还是拍照取字存进知识库。 */
    private int pendingCamCode = REQ_CAMERA;

    /** 让系统文件选择器一打开就落在「下载」目录：模型、mmproj、附件基本都在那儿。 */
    private static final String DOWNLOAD_URI =
            "content://com.android.externalstorage.documents/document/primary%3ADownload";

    private void startPicker(int requestCode, String[] mimes) {
        try {
            Intent i = new Intent(Intent.ACTION_OPEN_DOCUMENT);
            i.addCategory(Intent.CATEGORY_OPENABLE);
            i.setType("*/*");
            if (mimes != null) i.putExtra(Intent.EXTRA_MIME_TYPES, mimes);
            try {
                i.putExtra("android.provider.extra.INITIAL_URI", Uri.parse(DOWNLOAD_URI));
            } catch (Throwable ignored) {
            }
            startActivityForResult(i, requestCode);
        } catch (Throwable t) {
            Toast.makeText(this, "没有可用的文件选择器：" + t.getMessage(), Toast.LENGTH_LONG).show();
        }
    }

    @Override
    public void pickAttachment() {
        startPicker(REQ_ATTACH, new String[]{
                "image/*", "audio/*", "video/*", "text/*", "application/json", "application/xml",
                "application/javascript", "application/octet-stream"});
    }

    @Override
    public void pickMmprojFile() {
        startPicker(REQ_MMPROJ, null);
    }

    /** 对话页输入框旁那个「译」：转给本地翻译，结果回填输入框，发不发由用户决定。 */
    @Override
    public void translate(String text) {
        translateInput(text);
    }

    /** 从相册选一张图：13 以上用系统相册选择器（快、不用给整盘权限），老系统退回文件选择器。 */
    @Override
    public void pickGallery() {
        try {
            Intent i;
            if (Build.VERSION.SDK_INT >= 33) {
                i = new Intent("android.provider.action.PICK_IMAGES");
                i.setType("image/*");
            } else {
                i = new Intent(Intent.ACTION_OPEN_DOCUMENT);
                i.addCategory(Intent.CATEGORY_OPENABLE);
                i.setType("image/*");
            }
            startActivityForResult(i, REQ_GALLERY);
        } catch (Throwable t) {
            // 机型上没有这个相册选择器就用通用选择器顶上，不让按钮点了没反应
            startPicker(REQ_GALLERY, new String[]{"image/*"});
        }
    }

    /** 拍照问图：先要相机权限，拍完把相册里那张原图直接挂成附件。 */
    @Override
    public void pickCamera() {
        // 记住这条路的用途：授权回调里不能一律当成「拍照问图」，
        // 否则第一次点「取字入库」的人授权完会被带到另一条路上。
        pendingCamCode = REQ_CAMERA;
        if (Build.VERSION.SDK_INT >= 23 && checkSelfPermission(android.Manifest.permission.CAMERA)
                != android.content.pm.PackageManager.PERMISSION_GRANTED) {
            requestPermissions(new String[]{android.Manifest.permission.CAMERA}, REQ_CAM_PERM);
            return;
        }
        startCamera(REQ_CAMERA);
    }

    /** 拍照取字入库：同一套相机链路，只是拍完的用途不同（取字 → 存文档 → 重建索引）。 */
    @Override
    public void ingestPhoto() {
        pendingCamCode = REQ_CAM_INGEST;
        if (Build.VERSION.SDK_INT >= 23 && checkSelfPermission(android.Manifest.permission.CAMERA)
                != android.content.pm.PackageManager.PERMISSION_GRANTED) {
            requestPermissions(new String[]{android.Manifest.permission.CAMERA}, REQ_CAM_PERM);
            return;
        }
        startCamera(REQ_CAM_INGEST);
    }

    private void startCamera(int code) {
        try {
            File dir = new File(getCacheDir(), "attach");
            if (!dir.exists()) dir.mkdirs();
            File f = new File(dir, "cam" + System.currentTimeMillis() + ".jpg");
            pendingCameraUri = ShareFileProvider.uriFor(f);
            Intent i = new Intent(android.provider.MediaStore.ACTION_IMAGE_CAPTURE);
            i.putExtra(android.provider.MediaStore.EXTRA_OUTPUT, pendingCameraUri);
            i.addFlags(Intent.FLAG_GRANT_WRITE_URI_PERMISSION | Intent.FLAG_GRANT_READ_URI_PERMISSION);
            startActivityForResult(i, code);
        } catch (Throwable t) {
            Toast.makeText(this, "打不开相机：" + t.getMessage(), Toast.LENGTH_LONG).show();
        }
    }

    @Override
    public void pickGgufFile() {
        startPicker(REQ_GGUF, null);
    }

    /**
     * 拍照取字入库：把照片交给视觉模型抄字，落成一篇文档进 docs，然后重建知识库索引。
     * 全程在本机；模型不是多模态、或没挂视觉投影器时，直接说明原因，不做假成功。
     */
    private void ingestPhoto(final Uri uri) {
        final String stamp = new java.text.SimpleDateFormat("yyyyMMdd-HHmmss",
                java.util.Locale.CHINA).format(new java.util.Date());
        chat.note("📷 正在取字入库（用视觉模型抄字，可能要几十秒）…");
        new Thread(new Runnable() {
            @Override
            public void run() {
                String err = "";
                String text = "";
                File img = new File(new File(getCacheDir(), "attach"),
                        "ingest" + System.currentTimeMillis() + ".jpg");
                try {
                    File parent = img.getParentFile();
                    if (parent != null && !parent.exists()) parent.mkdirs();
                    InputStream in = getContentResolver().openInputStream(uri);
                    if (in == null) throw new IllegalStateException("读不到这张照片");
                    OutputStream out = new FileOutputStream(img);
                    byte[] buf = new byte[65536];
                    int n;
                    while ((n = in.read(buf)) > 0) out.write(buf, 0, n);
                    out.close();
                    in.close();
                    String ask = "把这张图里的文字完整抄下来，保持原来的顺序和分段。"
                            + "图里没有文字就写一句话说明这张图拍的是什么。不要总结，不要加解释。"
                            + "重要：如果你根本没收到图片、或者看不到图，就只回答「我看不到这张图」，"
                            + "绝对不要凭空猜图里写了什么。";
                    text = agent.quickAnswer(ask, img.getAbsolutePath(), 1200);
                    if (text.trim().length() == 0) {
                        err = agent.lastQuickError().length() > 0
                                ? agent.lastQuickError() : "模型没有输出内容";
                    } else if (text.contains("看不到这张图") || text.contains("无法看到")) {
                        // 模型其实没看到图：这时候存进知识库就是把编的内容当资料，必须拦下
                        err = "模型说它看不到这张图";
                        text = "";
                    }
                } catch (Throwable t) {
                    err = String.valueOf(t.getMessage());
                }
                final String errF = err;
                final String textF = text;
                runOnUiThread(new Runnable() {
                    @Override
                    public void run() {
                        if (errF.length() > 0) {
                            chat.note("📷 取字失败：" + errF
                                    + "（要能看图：主模型需为多模态，并在设置里选好视觉投影器）");
                            return;
                        }
                        File docs = new File(getFilesDir(), "docs");
                        if (!docs.exists()) docs.mkdirs();
                        File out = new File(docs, "拍照取字_" + stamp + ".md");
                        String body = "# 拍照取字 " + stamp + "\n\n" + textF + "\n";
                        try {
                            Util.writeText(out, body);
                        } catch (Throwable t) {
                            chat.note("📷 取到字了，但写文件失败：" + t.getMessage());
                            return;
                        }
                        chat.note("📷 已存成文档：" + out.getName() + " · " + textF.length()
                                + " 字，正在重建索引…");
                        new Thread(new Runnable() {
                            @Override
                            public void run() {
                                final KnowledgeBase.Result r = KnowledgeBase.build(MainActivity.this, null);
                                final String msg = r.ok
                                        ? "📚 索引已更新：" + r.msg
                                        : "📚 文档已存好，但索引没建成：" + r.msg;
                                runOnUiThread(new Runnable() {
                                    @Override
                                    public void run() {
                                        chat.note(msg);
                                        if (settings != null) settings.refreshKb();
                                    }
                                });
                            }
                        }, "kb-rebuild").start();
                    }
                });
            }
        }, "photo-ingest").start();
    }

    @Override
    public void pickSubModel(String role) {
        pendingSubRole = role == null ? "" : role;
        startPicker(REQ_SUB, new String[]{"application/octet-stream", "*/*"});
    }

    @Override
    public void exportBackup() {
        Intent i = new Intent(Intent.ACTION_CREATE_DOCUMENT);
        i.addCategory(Intent.CATEGORY_OPENABLE);
        i.setType("application/zip");
        i.putExtra(Intent.EXTRA_TITLE, "ai-coder-backup.zip");
        try {
            startActivityForResult(i, REQ_BK_EXPORT);
        } catch (Throwable t) {
            toast("这台手机没有可用的保存入口：" + t);
        }
    }

    @Override
    public void importBackup() {
        startPicker(REQ_BK_IMPORT, new String[]{"application/zip", "application/octet-stream", "*/*"});
    }

    private void toast(String s) {
        Toast.makeText(this, s, Toast.LENGTH_LONG).show();
    }

    /**
     * 把用户从系统选择器里挑的 gguf 复制进 files/models，校验头是不是真 GGUF，
     * 成功后直接填好对应角色路径——不再让人手抄一长串路径。
     */
    private void importSubModel(final Uri uri, final String role) {
        ModelImport.copy(this, uri, "导入子智能体模型",
                "正在导入 " + role + " 模型…\n" + fileNameOf(uri),
                ".gguf", true, 1024 * 1024, false, new ModelImport.Done() {
                    @Override
                    public void onReady(File d, String warning) {
                        prefs.setStr("sub_" + role + "_path", d.getAbsolutePath());
                        if (settings != null) settings.setSubPath(role, d.getAbsolutePath());
                        Toast.makeText(MainActivity.this,
                                role + " 已导入：" + d.getName() + "（" + Util.humanSize(d.length()) + "）",
                                Toast.LENGTH_LONG).show();
                    }
                });
    }

    @Override
    public void syncAdRules() {
        toast("开始同步公开规则（EasyList China / uBO / AdGuard）…");
        new Thread(new Runnable() {
            @Override
            public void run() {
                final String msg = adBlock.syncNow(MainActivity.this);
                runOnUiThread(new Runnable() {
                    @Override
                    public void run() {
                        toast(msg);
                        if (settings != null) settings.refreshAdRuleStatus();
                    }
                });
            }
        }).start();
    }

    @Override
    public void downloadModel(final String url, final String fileName) {
        ModelDownload.start(this, url, null, fileName, 1024 * 1024, true, "下载模型",
                "准备下载…\n" + fileName, null, new ModelDownload.Done() {
                    @Override
                    public void onReady(File d) {
                        engine.unload();
                        loadedPath = "";
                        prefs.setStr(Prefs.K_MODEL_PATH, d.getAbsolutePath());
                        prefs.setStr(Prefs.K_MODE, "local");
                        settings.rebuildInfo();
                        updateStatus();
                        Toast.makeText(MainActivity.this, "模型已就绪，回到对话页开始使用",
                                Toast.LENGTH_LONG).show();
                    }
                });
    }

    @Override
    public void unloadModel() {
        engine.unload();
        loadedPath = "";
        updateStatus();
        settings.rebuildInfo();
        Toast.makeText(this, "已卸载模型，释放内存", Toast.LENGTH_SHORT).show();
    }

    /** 按设置启停本地 API；端口改了就地重启，不留旧监听。 */
    private void syncHttpServer() {
        localApi().sync();
    }



    @Override
    public void onSaved() {
        String p = prefs.modelPath();
        if (engine.isLoaded() && p != null && !p.equals(loadedPath)) {
            engine.unload();
            loadedPath = "";
        }
        if (adBlock != null && browser != null) {
            browser.controller().setPurify(adBlock, prefs.purify(), prefs.purifyStrict());
            Tuning tune = new Tuning(prefs, new DeviceProfile(this));
            adBlock.setLimits(tune.adRules(), 60);
            browser.controller().setTimeouts(prefs.searchTimeout(), tune.fetchTimeoutMs());
            browser.controller().setCaps(tune.jsTextCap(), tune.pageChars());
            if (agent != null) agent.syncTimeouts();
        }
        updateStatus();
        settings.rebuildInfo();
        syncHttpServer();
    }

    @Override
    protected void onActivityResult(int requestCode, int resultCode, Intent data) {
        super.onActivityResult(requestCode, resultCode, data);
        if (requestCode == REQ_DOCS && resultCode == RESULT_OK && data != null) {
            importDocs(data);
            return;
        }
        if (requestCode == REQ_BK_EXPORT && resultCode == RESULT_OK && data != null && data.getData() != null) {
            final String r = Backup.exportZip(this, data.getData());
            App.append("debug_backup.txt", "[备份] 导出：" + r.replace("\n", " | "));
            Toast.makeText(this, r.length() > 220 ? r.substring(0, 220) + "…" : r, Toast.LENGTH_LONG).show();
            return;
        }
        if (requestCode == REQ_BK_IMPORT && resultCode == RESULT_OK && data != null && data.getData() != null) {
            final String r = Backup.importZip(this, data.getData());
            App.append("debug_backup.txt", "[备份] 导入：" + r.replace("\n", " | "));
            new android.app.AlertDialog.Builder(this)
                    .setTitle("恢复结果")
                    .setMessage(r)
                    .setPositiveButton("知道了", null)
                    .show();
            return;
        }
        if (requestCode == REQ_SUB && resultCode == RESULT_OK && data != null) {
            Uri u = data.getData();
            if (u != null) importSubModel(u, pendingSubRole);
            return;
        }
        if (requestCode == REQ_MMPROJ && resultCode == RESULT_OK && data != null) {
            Uri u = data.getData();
            if (u != null) importMmproj(u);
            return;
        }
        if (requestCode == REQ_ASR && resultCode == RESULT_OK && data != null) {
            Uri u = data.getData();
            if (u != null) importAsrModel(u);
            return;
        }
        if (requestCode == REQ_AUDIO_MP && resultCode == RESULT_OK && data != null) {
            Uri u = data.getData();
            if (u != null) importAudioMmproj(u);
            return;
        }
        if (requestCode == REQ_GALLERY && resultCode == RESULT_OK && data != null) {
            Uri u = data.getData();
            if (u != null) attachFile(u);
            return;
        }
        if (requestCode == REQ_CAMERA) {
            Uri u = pendingCameraUri;
            pendingCameraUri = null;
            if (resultCode != RESULT_OK || u == null) return;
            attachFile(u);
            return;
        }
        if (requestCode == REQ_CAM_INGEST) {
            Uri u = pendingCameraUri;
            pendingCameraUri = null;
            if (resultCode != RESULT_OK || u == null) return;
            ingestPhoto(u);
            return;
        }
        if (requestCode == REQ_ATTACH && resultCode == RESULT_OK && data != null) {
            Uri u = data.getData();
            if (u != null) attachFile(u);
            return;
        }
        if (requestCode == REQ_GGUF && resultCode == RESULT_OK && data != null) {
            final Uri uri = data.getData();
            if (uri == null) return;
            final TextView msg = new TextView(this);
            msg.setText("正在导入模型文件…");
            msg.setTextColor(getResources().getColor(R.color.text));
            msg.setPadding(Util.dp(this, 20), Util.dp(this, 16), Util.dp(this, 20), Util.dp(this, 16));
            final AlertDialog dlg = new AlertDialog.Builder(this)
                    .setTitle("导入 GGUF")
                    .setView(msg)
                    .setCancelable(false)
                    .create();
            dlg.show();
            new Thread(new Runnable() {
                @Override
                public void run() {
                    String err = "";
                    File dest = null;
                    try {
                        String name = fileNameOf(uri);
                        if (!name.toLowerCase(java.util.Locale.US).endsWith(".gguf")) name = name + ".gguf";
                        File dir = new File(getFilesDir(), "models");
                        if (!dir.exists()) dir.mkdirs();
                        dest = new File(dir, Util.safeName(name));
                        InputStream in = getContentResolver().openInputStream(uri);
                        OutputStream out = new FileOutputStream(dest);
                        byte[] buf = new byte[65536];
                        int n;
                        long done = 0;
                        while ((n = in.read(buf)) > 0) {
                            out.write(buf, 0, n);
                            done += n;
                        }
                        out.close();
                        in.close();
                        if (done < 1024 * 1024) err = "文件太小，可能选错了";
                        else if (!Gguf.isGguf(dest)) err = "这不是 GGUF 模型文件：" + Gguf.rejectReason(dest);
                    } catch (Throwable t) {
                        err = String.valueOf(t.getMessage());
                    }
                    final String errf = err;
                    final File destf = dest;
                    runOnUiThread(new Runnable() {
                        @Override
                        public void run() {
                            try {
                                dlg.dismiss();
                            } catch (Throwable ignored) {
                            }
                            if (errf.length() > 0 || destf == null) {
                                // 失败就删掉刚复制进来的那份：否则 models 目录里会留下一堆
                                // 半截文件或非 GGUF 的垃圾，下次扫描模型又会被它绊一次。
                                if (destf != null) {
                                    try {
                                        destf.delete();
                                    } catch (Throwable ignored) {
                                    }
                                }
                                Toast.makeText(MainActivity.this, "导入失败：" + errf, Toast.LENGTH_LONG).show();
                                return;
                            }
                            engine.unload();
                            loadedPath = "";
                            prefs.setStr(Prefs.K_MODEL_PATH, destf.getAbsolutePath());
                            prefs.setStr(Prefs.K_MODE, "local");
                            settings.rebuildInfo();
                            settings.refreshModels();
                            updateStatus();
                            Toast.makeText(MainActivity.this, "已导入 " + destf.getName(), Toast.LENGTH_LONG).show();
                        }
                    });
                }
            }, "model-import").start();
        }
    }

    /** 选 mmproj：直接落到 files/models 里，路径稳定，重装/重启都还在。 */
    private void importMmproj(final Uri uri) {
        importProjector(uri, false);
    }

    /** 音频投影器：同一套导入流程，只是落到 K_AUDIO_MMPROJ，不动视觉开关。 */
    private void importAudioMmproj(final Uri uri) {
        importProjector(uri, true);
    }

    private void importProjector(final Uri uri, final boolean forAudio) {
        ModelImport.copy(this, uri, forAudio ? "导入音频 mmproj" : "导入 mmproj",
                forAudio ? "正在导入音频投影器…" : "正在导入视觉投影器…",
                ".gguf", true, 4L * 1024 * 1024, true, new ModelImport.Done() {
                    @Override
                    public void onReady(File d, String warning) {
                        if (forAudio) {
                            prefs.setStr(Prefs.K_AUDIO_MMPROJ, d.getAbsolutePath());
                        } else {
                            prefs.setStr(Prefs.K_MMPROJ, d.getAbsolutePath());
                            prefs.setB(Prefs.K_VISION, true);
                        }
                        // 换投影器必须重挂：旧 mctx 还指向上一个文件
                        engine.unload();
                        loadedPath = "";
                        settings.rebuildInfo();
                        updateStatus();
                        Toast.makeText(MainActivity.this, warning.length() > 0 ? warning
                                : (forAudio ? "已导入音频投影器，发带音频的消息会重新加载并挂上"
                                            : "已导入 mmproj，发一句话会重新加载并挂上"),
                                Toast.LENGTH_LONG).show();
                    }
                });
    }

    @Override
    public void pickAudioMmproj() {
        startPicker(REQ_AUDIO_MP, null);
    }

    /** 下载 Omni 音频投影器：ModelScope 直链，支持 Range 多线程，进度可看，下完自动选中。 */
    @Override
    public void downloadAudioMmproj() {
        String url = "https://modelscope.cn/api/v1/models/ggml-org/Qwen2.5-Omni-3B-GGUF/repo"
                + "?Revision=master&FilePath=mmproj-Qwen2.5-Omni-3B-Q8_0.gguf";
        String fileName = "mmproj-Qwen2.5-Omni-3B-Q8_0.gguf";
        File dir = new File(getFilesDir(), "models");
        File dest = new File(dir, fileName);
        if (dest.exists() && dest.length() > 100L * 1024 * 1024) {
            prefs.setStr(Prefs.K_AUDIO_MMPROJ, dest.getAbsolutePath());
            settings.refreshAudioInfo();
            Toast.makeText(this, "音频投影器已在本地，直接选中", Toast.LENGTH_SHORT).show();
            return;
        }
        ModelDownload.start(this, url, null, fileName, 100L * 1024 * 1024, true, "下载音频投影器",
                "准备下载…\n" + fileName + "（约 1.5GB）", null, new ModelDownload.Done() {
                    @Override
                    public void onReady(File d) {
                        prefs.setStr(Prefs.K_AUDIO_MMPROJ, d.getAbsolutePath());
                        engine.unload();
                        loadedPath = "";
                        settings.rebuildInfo();
                        Toast.makeText(MainActivity.this, "音频投影器已就绪，勾上「音频直接喂给模型」即可",
                                Toast.LENGTH_LONG).show();
                    }
                });
    }

    // ------------------------------------------------------------- 音频：录音 → 本地转写 → 进对话

    /** 🎤：没在录就开始，正在录就停下并转写；设置里开了「免按键对话」时，点一下进入连续对话。 */
    @Override
    public void micToggle() {
        if (handsFree) {
            exitHandsFree();
            return;
        }
        if (chat.isRecording()) {
            stopAndTranscribe(false);
            return;
        }
        if (!prefs.asrOn()) {
            Toast.makeText(this, "语音功能在设置里关着（设置 → 音频处理 → 语音转写）", Toast.LENGTH_LONG).show();
            return;
        }
        if (prefs.asrModel().length() == 0) {
            Toast.makeText(this, "还没选语音模型：设置 → 音频处理 → 选择 whisper 模型", Toast.LENGTH_LONG).show();
            return;
        }
        if (Build.VERSION.SDK_INT >= 23
                && checkSelfPermission(android.Manifest.permission.RECORD_AUDIO)
                != android.content.pm.PackageManager.PERMISSION_GRANTED) {
            requestPermissions(new String[]{android.Manifest.permission.RECORD_AUDIO}, REQ_MIC);
            return;
        }
        if (prefs.voiceHandsFree()) enterHandsFree();
        else startRecording();
    }

    /** 进入免按键对话：一直听，说完自动发，答案念完自动接着听。 */
    private void enterHandsFree() {
        handsFree = true;
        handsFreeWaiting = false;
        chat.setHandsFree(true);
        chat.note("🎧 免按键对话已开：直接说话，停下来就会自动发出去；答案会念给你听，念完继续听。"
                + "再点一下麦克风退出。");
        beginHandsFreeRound();
    }

    /** 退出免按键对话：手上这段照常收下并转写，不再自动开下一轮。 */
    private void exitHandsFree() {
        handsFree = false;
        handsFreeWaiting = false;
        chat.setHandsFree(false);
        if (duplex != null) duplex.stop();
        if (tts != null && tts.isSpeaking()) tts.stop();
        if (chat.isRecording()) {
            stopAndTranscribe(false);
            return;
        }
        chat.note("🎧 免按键对话已关");
    }

    /** 开一轮「听」：正在回答或正在念就先等一下，别把自己的声音录进去。 */
    private void beginHandsFreeRound() {
        if (!handsFree) return;
        if (chat.isRecording()) return;
        if (agent != null && agent.isBusy()) {
            handsFreeWaiting = true;
            return;
        }
        if (tts != null && tts.isSpeaking()) return;
        handsFreeWaiting = false;
        startRecording();
    }

    @Override
    public void onRequestPermissionsResult(int code, String[] perms, int[] results) {
        super.onRequestPermissionsResult(code, perms, results);
        if (code == REQ_MIC) {
            boolean ok = results != null && results.length > 0
                    && results[0] == android.content.pm.PackageManager.PERMISSION_GRANTED;
            if (ok) {
                if (handsFree) beginHandsFreeRound();
                else startRecording();
            } else {
                Toast.makeText(this, "没有麦克风权限，录不了音", Toast.LENGTH_LONG).show();
            }
            return;
        }
        if (code == REQ_CAM_PERM) {
            boolean ok = results != null && results.length > 0
                    && results[0] == android.content.pm.PackageManager.PERMISSION_GRANTED;
            if (ok) startCamera(pendingCamCode);
            else Toast.makeText(this, "没有相机权限，拍不了；可以改用相册选图", Toast.LENGTH_LONG).show();
            return;
        }
        if (code == REQ_NOTIF_PERM) {
            boolean ok = results != null && results.length > 0
                    && results[0] == android.content.pm.PackageManager.PERMISSION_GRANTED;
            if (!ok) {
                // 不给也能用，只是任务完成提醒、每日早报弹不出来，得说清楚，别让用户以为坏了
                Toast.makeText(this, "没给通知权限：应用照常能用，只是完成提醒和每日早报不会弹出来",
                        Toast.LENGTH_LONG).show();
            }
        }
    }

    private void startRecording() {
        // 录音前必须先把全双工监听关掉：两条链路抢同一个麦克风，谁先占谁成功，另一条直接失败
        if (duplex != null) duplex.stop();
        File dir = new File(getCacheDir(), "attach");
        if (!dir.exists()) dir.mkdirs();
        File f = new File(dir, "rec" + System.currentTimeMillis() + ".wav");
        // 免按键模式才装自动断句：普通模式仍是「再点一下结束」，不然说话稍一停顿就被切断
        if (handsFree) {
            recorder.setSilenceRule(prefs.voiceSilenceMs(), prefs.voiceThreshold(), new Runnable() {
                @Override
                public void run() {
                    if (!chat.isRecording()) return;
                    stopAndTranscribe(true);
                }
            });
        } else {
            recorder.setSilenceRule(0, prefs.voiceThreshold(), null);
        }
        boolean ok = recorder.start(f, 180, new Recorder.Level() {
            @Override
            public void onLevel(final float rms, final int seconds) {
                chat.setMicState(seconds > 0 || rms > 0, seconds, rms);
            }
        });
        if (!ok) {
            Toast.makeText(this, "录音失败：" + recorder.lastError(), Toast.LENGTH_LONG).show();
            if (handsFree) exitHandsFree();
            return;
        }
        chat.setMicState(true, 0, 0);
        // 录音同时先把模型预热，省得停下后才开始加载
        new Thread(new Runnable() {
            @Override
            public void run() {
                ensureAsr();
            }
        }, "asr-warm").start();
        if (handsFree) {
            Toast.makeText(this, "在听…说完停一下就自动发出去", Toast.LENGTH_SHORT).show();
        } else {
            Toast.makeText(this, "开始录音，再点 🎤 结束并本地转写（最长 3 分钟）", Toast.LENGTH_SHORT).show();
        }
    }

    /** 停录音 → 16k 单声道 → whisper → 写进输入框（用户可改再发）。autoSend=true 时转写完直接发出去。 */
    private void stopAndTranscribe(final boolean autoSend) {
        final File f = recorder.file();
        final int secs = recorder.seconds();
        final boolean voiced = recorder.hadVoice();
        recorder.stop();
        chat.setMicState(false, 0, 0);
        if (f == null || !f.exists() || f.length() < 44 + 16000) {
            if (autoSend) {
                // 免按键模式下「没说话」不是错误，安静地再听一轮
                chat.note("🎧 这一段没听到人声，继续听…");
                beginHandsFreeRound();
            } else {
                Toast.makeText(this, "这段太短（不到 0.5 秒），没送进识别", Toast.LENGTH_SHORT).show();
            }
            return;
        }
        if (autoSend && !voiced) {
            chat.note("🎧 这一段只有环境噪音，没送去识别");
            beginHandsFreeRound();
            return;
        }
        if (!autoSend) Toast.makeText(this, "录音结束（" + secs + "s），正在本地转写…", Toast.LENGTH_SHORT).show();
        new Thread(new Runnable() {
            @Override
            public void run() {
                String errText = "";
                String text = "";
                long t0 = System.currentTimeMillis();
                try {
                    if (!ensureAsr()) {
                        errText = asr.lastError();
                    } else {
                        AudioDecode.Result r = AudioDecode.decodeUri(MainActivity.this,
                                android.net.Uri.fromFile(f), AudioDecode.TARGET_RATE);
                        String lang = prefs.asrLang();
                        text = asr.transcribe(r.pcm16k, "auto".equalsIgnoreCase(lang) ? "" : lang,
                                false, new Tuning(MainActivity.this).asrThreads());
                        if (text.length() == 0) errText = asr.lastError();
                    }
                } catch (Throwable t) {
                    errText = String.valueOf(t.getMessage());
                }
                final String tt = text, ee = errText;
                final long ms = System.currentTimeMillis() - t0;
                App.append("debug_audio.txt", "[录音] " + secs + "s → " + (tt.length() > 0 ? tt : "（空）")
                        + " · " + ms + "ms · err=" + ee + (autoSend ? " · 免按键" : ""));
                runOnUiThread(new Runnable() {
                    @Override
                    public void run() {
                        if (tt.trim().length() == 0) {
                            if (autoSend) {
                                chat.note("🎧 没听清（" + (ee.length() > 0 ? ee : "空结果") + "），继续听…");
                                beginHandsFreeRound();
                            } else {
                                Toast.makeText(MainActivity.this, "没识别出文字：" + ee, Toast.LENGTH_LONG).show();
                            }
                            return;
                        }
                        // 留一份给「出纪要」用：不管后面是挂成原生音频给模型听，还是填进输入框，
                        // 这段转写都得落盘。以前只在填输入框那条路上写，开了原生音频再点「出纪要」
                        // 拿到的会是上一段录音的旧文本。
                        try {
                            File nd = new File(getFilesDir(), "notes");
                            if (!nd.exists()) nd.mkdirs();
                            Util.writeText(new File(nd, "last_transcript.txt"), tt);
                        } catch (Throwable ignored) {
                        }
                        if (prefs.audioNative() && engine.hasAudio()) {
                            // 模型自己会听：把录音挂成音频附件，发送时音频直接进模型（转写只作参考）
                            chat.attachAudio("录音.wav", tt, f.getAbsolutePath());
                            chat.note("🎤 录音已挂上（模型原生音频），转写参考：" + tt);
                            if (autoSend) chat.submit();
                            return;
                        }
                        chat.prefill(tt);
                        chat.note("🎤 已本地转写（" + (ms / 1000.0) + "s，模型 " + asr.threads() + " 线程）：" + tt);
                        if (autoSend) {
                            // 免按键：转写完直接发，用户不用再点发送
                            handsFreeWaiting = true;
                            chat.submit();
                        }
                    }
                });
            }
        }, "asr-transcribe").start();
    }

    /** 语音模型按需加载；换模型/没加载时都会自己拉起来。 */
    private synchronized boolean ensureAsr() {
        // 解析逻辑放在 Prefs 里，自检（Agent）和录音走同一套，避免两条路各扫一遍还扫不出同一个模型
        String p = prefs.asrModelAuto();
        if (p == null || p.length() == 0) return false;
        if (asr.isLoaded() && p.equals(asrLoadedPath)) return true;
        asr.unload();
        int th = new Tuning(this).asrThreads();
        boolean ok = asr.load(p, th);
        asrLoadedPath = ok ? p : "";
        App.append("debug_audio.txt", "[语音模型] " + (ok ? asr.info() : ("加载失败 " + asr.lastError())));
        return ok;
    }

    /** 在 files/models 里找 whisper 模型：统一用 Prefs.scanWhisper，别在两处各写一套。 */
    private String findAsrModel() {
        return Prefs.scanWhisper(new File(getFilesDir(), "models"));
    }

    /** 页面懒加载时也要拿到真实监听状态，不能只显示“读取中…”。 */
    @Override
    public void syncHttp() {
        syncHttpServer();
    }

    /** 在 App 内看日志：读文件尾部（最多 60K 字符），弹窗可滚动、可一键复制。 */
    @Override
    public void showLog(String name) {
        dataOps().showLog(name);
    }

    @Override
    public void clearLogs() {
        dataOps().clearLogs();
    }

    /** 只清对话：界面 + 内存历史 + chat.json。模型、设置、工作区都不动。 */
    @Override
    public void clearChatHistory() {
        dataOps().clearChatHistory();
    }

    /** 清空工作区里的文件（README 会在下次进入工作区时自动重建）。 */
    @Override
    public void clearWorkspace() {
        dataOps().clearWorkspace();
    }


    /** 一键清空历史信息：全部对话会话（含回收站副本） + 日志 + 工作区，模型与设置保留。 */
    @Override
    public void factoryReset() {
        dataOps().factoryReset();
    }

    @Override
    public String dataSummary() {
        return dataOps().summary();
    }

    @Override
    public void speakAnswer(String text) {
        // 回答已经落地：免按键模式解除「等回答」状态，接着该念就念、该继续听就继续听
        handsFreeWaiting = false;
        if (!prefs.ttsOn()) {
            if (handsFree) beginHandsFreeRound();
            return;
        }
        if (tts == null || !tts.isReady()) {
            App.append("debug_audio.txt", "[TTS] 未就绪 · " + (tts == null ? "null" : tts.info()));
            if (handsFree) beginHandsFreeRound();
            return;
        }
        tts.setRate(prefs.ttsRate());
        tts.setMaxChars(prefs.ttsMaxChars());
        boolean spoke = tts.speak(text);
        App.append("debug_audio.txt", "[TTS] speak=" + spoke + " · " + tts.info() + " · rate=" + prefs.ttsRate());
        if (spoke) {
            chat.note("🔊 正在朗读本次回答");
            startDuplexListening();
        } else if (handsFree) beginHandsFreeRound();
    }

    /** 开口打断的标记：朗读是被用户打断的，onDone 里就不要再自动开下一轮（已经在录了）。 */
    private volatile boolean bargeInHappened = false;

    /**
     * 朗读期间开全双工监听：用户一开口就停下朗读、直接开始录他这句。
     * 只在免按键模式、设置里开着「说话可打断」、且朗读真的在念时才开。
     */
    private void startDuplexListening() {
        if (duplex == null || !handsFree || !prefs.duplexOn()) return;
        if (!tts.isSpeaking()) return;
        bargeInHappened = false;
        boolean ok = duplex.start(this, prefs.voiceThreshold(), prefs.duplexTriggerMs(),
                prefs.duplexBurst(), new Duplex.BargeIn() {
                    @Override
                    public void onBargeIn() {
                        bargeInHappened = true;
                        try {
                            if (duplex != null) duplex.stop();
                        } catch (Throwable ignored) {
                        }
                        try {
                            if (tts != null) tts.stop();
                        } catch (Throwable ignored) {
                        }
                        if (!handsFree) return;
                        handsFreeWaiting = false;
                        chat.note("✋ 听到你开口，朗读已停下，直接说");
                        if (!chat.isRecording()) startRecording();
                    }
                });
        if (!ok) {
            chat.note("全双工没开起来（" + duplex.lastError() + "），这一轮仍是念完再听");
            App.append("debug_audio.txt", "[全双工] 开启失败：" + duplex.lastError());
        }
    }

    @Override
    public void stopSpeak() {
        if (duplex != null) duplex.stop();
        if (tts != null && tts.isSpeaking()) tts.stop();
    }

    @Override
    public void pickAsrModel() {
        startPicker(REQ_ASR, new String[]{"application/octet-stream", "*/*"});
    }

    /**
     * 出纪要：把最近一段录音的转写拿来做三件事——分段摘要、待办清单、关键结论，
     * 落成一篇文档进工作区。全程本地，录音和文字都不出手机。
     */
    @Override
    public void makeDigest() {
        File f = new File(new File(getFilesDir(), "notes"), "last_transcript.txt");
        if (!f.exists() || f.length() < 40) {
            chat.note("📝 还没有可用的录音转写：先用 🎤 录一段（或把音频当附件发进来），再来出纪要");
            return;
        }
        chat.note("📝 正在整理纪要（本地模型，长录音要多等一会儿）…");
        new Thread(new Runnable() {
            @Override
            public void run() {
                String src = "";
                try {
                    src = Util.readText(f);
                } catch (Throwable ignored) {
                }
                if (src.trim().length() == 0) {
                    runOnUiThread(new Runnable() {
                        @Override
                        public void run() {
                            chat.note("📝 转写文件是空的，先重新录一段");
                        }
                    });
                    return;
                }
                // 太长就分段摘要，再汇总：小模型一次吃不下整场会议
                String material = src;
                boolean cut = src.length() > 24000;
                if (material.length() > 6000) {
                    StringBuilder sb = new StringBuilder();
                    int step = 4000;
                    int part = 0;
                    for (int i = 0; i < material.length() && part < 6; i += step, part++) {
                        String seg = material.substring(i, Math.min(material.length(), i + step));
                        String one = agent.quickAnswer("下面是录音转写的一段。用三句话概括这段说了什么，"
                                + "只写内容，不要评价：\n" + seg, null, 400);
                        if (one.length() > 0) sb.append("第").append(part + 1).append("段：").append(one).append("\n");
                    }
                    material = sb.length() > 0 ? sb.toString() : material.substring(0, 6000);
                }
                if (cut) {
                    material = material + "\n（说明：转写太长，这里只处理了前面约 2.4 万字）\n";
                }
                String ask = "下面是会议/课堂录音的转写（或分段摘要）。请输出三部分，用中文：\n"
                        + "一、要点：按时间顺序列 5–10 条，每条一行；\n"
                        + "二、待办：谁要做什么、什么时候，做成勾选清单；没有明确待办就写「本次没有明确待办」；\n"
                        + "三、结论：2–4 句话。\n"
                        + "只依据材料，材料没说的不要编。\n\n材料：\n" + material;
                String out = agent.quickAnswer(ask, null, 1600);
                final String err = agent.lastQuickError();
                final String res = out;
                runOnUiThread(new Runnable() {
                    @Override
                    public void run() {
                        if (res.trim().length() == 0) {
                            chat.note("📝 纪要没做出来：" + (err.length() > 0 ? err : "模型没有输出"));
                            return;
                        }
                        String stamp = new java.text.SimpleDateFormat("yyyyMMdd-HHmmss",
                                java.util.Locale.CHINA).format(new java.util.Date());
                        String name = "纪要_" + stamp + ".md";
                        File out = new File(ws.dir(), name);
                        try {
                            Util.writeText(out, "# 录音纪要 " + stamp + "\n\n" + res + "\n");
                        } catch (Throwable t) {
                            chat.note("📝 纪要生成了，但写文件失败：" + t.getMessage());
                            return;
                        }
                        chat.note("📝 纪要已存成工作区文件：" + name + "（" + res.length() + " 字）");
                        editor.refreshFilesOnly();
                    }
                });
            }
        }, "digest").start();
    }

    /** 本地翻译：中文多的译成英文，其余译成中文，结果填回输入框让用户自己确认。 */
    public void translateInput(final String text) {
        if (text == null || text.trim().length() == 0) {
            chat.note("🌐 输入框是空的：先写要翻译的话，再点译");
            return;
        }
        final String t = text.trim();
        final boolean toEn = countCjk(t) >= t.length() / 4;
        chat.note("🌐 正在本地翻译成" + (toEn ? "英文" : "中文") + "…");
        new Thread(new Runnable() {
            @Override
            public void run() {
                String ask = "把下面这段文字翻译成" + (toEn ? "英文" : "简体中文")
                        + "。只输出译文，不要解释，不要加引号，保留原有的换行：\n" + t;
                final String out = agent.quickAnswer(ask, null, 1200);
                final String err = agent.lastQuickError();
                runOnUiThread(new Runnable() {
                    @Override
                    public void run() {
                        if (out.trim().length() == 0) {
                            chat.note("🌐 翻译没做成：" + (err.length() > 0 ? err : "模型没有输出"));
                            return;
                        }
                        chat.prefill(out.trim());
                        chat.note("🌐 译文已填进输入框，确认后再发");
                    }
                });
            }
        }, "translate").start();
    }

    private static int countCjk(String s) {
        return Util.countCjk(s);
    }

    /** 本机在局域网里的地址：拿不到就退回回环地址，并在卡上说明。 */
    private String lanIp() {
        return Util.lanIp();
    }

    /** 连接卡：把地址、端口、令牌、怎么用写在一起，复制给别的设备就能照做。 */
    @Override
    public String httpCard() {
        return LocalApi.card(prefs);
    }

    /** 通知使用权有没有给（这条只能用户自己在系统设置里开，App 没法弹窗要）。 */
    @Override
    public boolean notifyAccess() {
        try {
            String flat = android.provider.Settings.Secure.getString(getContentResolver(),
                    "enabled_notification_listeners");
            return flat != null && flat.contains(getPackageName());
        } catch (Throwable t) {
            return false;
        }
    }

    /** 把最近收集到的通知做成摘要与待办。没授权、没通知都直接说清楚，不编。 */
    @Override
    public void digestNotifications() {
        if (!notifyAccess()) {
            chat.note("🔔 还没给通知使用权：设置 → 音频与附件 → 通知摘要 → 去授权页。"
                    + "不给也能用，只是没有通知可读。");
            return;
        }
        final File f = new File(getFilesDir(), "notify.txt");
        if (!f.exists() || f.length() < 20) {
            chat.note("🔔 还没有收到通知。授权之后新来的通知会记在本机，过一会儿再来。");
            return;
        }
        chat.note("🔔 正在把最近的通知整理成摘要…");
        new Thread(new Runnable() {
            @Override
            public void run() {
                String src = "";
                try {
                    src = Util.readText(f);
                } catch (Throwable ignored) {
                }
                if (src.length() > 6000) src = src.substring(src.length() - 6000);
                String ask = "下面是手机最近收到的通知（每行：时间 \t 应用 \t 标题 \t 正文）。请用中文输出三部分：\n"
                        + "一、值得处理的：合并同一件事的重复通知，列 5 条以内，每条写「谁发的 + 什么事 + 要不要动手」；\n"
                        + "二、待办清单：需要你亲自做的，做成勾选清单；没有就写「没有明确待办」；\n"
                        + "三、可以不看的：广告、营销、重复提醒，一句话带过。\n"
                        + "只依据通知内容，不要补没写的信息。\n\n" + src;
                final String out = agent.quickAnswer(ask, null, 1200);
                final String err = agent.lastQuickError();
                runOnUiThread(new Runnable() {
                    @Override
                    public void run() {
                        if (out.trim().length() == 0) {
                            chat.note("🔔 摘要没做出来：" + (err.length() > 0 ? err : "模型没有输出"));
                            return;
                        }
                        chat.note("🔔 通知摘要（只在本机处理）：\n\n" + out.trim());
                    }
                });
            }
        }, "notify-digest").start();
    }

    /** 选本地文档（可多选）导入 files/docs，随后可去「知识库」重建索引。 */
    @Override
    public void pickDocs() {
        Intent i = new Intent(Intent.ACTION_OPEN_DOCUMENT);
        i.addCategory(Intent.CATEGORY_OPENABLE);
        i.setType("*/*");
        i.putExtra(Intent.EXTRA_ALLOW_MULTIPLE, true);
        try {
            startActivityForResult(i, REQ_DOCS);
        } catch (Throwable t) {
            Toast.makeText(this, "这台手机没有可用的文件选择器：" + t, Toast.LENGTH_LONG).show();
        }
    }

    /** 把选中的文档复制进 files/docs（App 私有，不申请存储权限）。 */
    private void importDocs(Intent data) {
        final java.util.ArrayList<Uri> uris = new java.util.ArrayList<Uri>();
        android.content.ClipData clip = data.getClipData();
        if (clip != null) {
            for (int i = 0; i < clip.getItemCount(); i++) {
                Uri u = clip.getItemAt(i).getUri();
                if (u != null) uris.add(u);
            }
        } else if (data.getData() != null) {
            uris.add(data.getData());
        }
        if (uris.isEmpty()) return;
        new Thread(new Runnable() {
            @Override
            public void run() {
                File dir = new File(getFilesDir(), "docs");
                if (!dir.exists()) dir.mkdirs();
                int ok = 0;
                for (Uri u : uris) {
                    try {
                        String name = Util.safeName(fileNameOf(u));
                        if (name.length() == 0) continue;
                        InputStream in = getContentResolver().openInputStream(u);
                        if (in == null) continue;
                        File dest = new File(dir, name);
                        OutputStream out = new FileOutputStream(dest);
                        byte[] buf = new byte[8192];
                        int n;
                        while ((n = in.read(buf)) > 0) out.write(buf, 0, n);
                        out.close();
                        in.close();
                        ok++;
                    } catch (Throwable ignored) {
                    }
                }
                final int done = ok;
                runOnUiThread(new Runnable() {
                    @Override
                    public void run() {
                        Toast.makeText(MainActivity.this,
                                "已导入 " + done + " 个文档到 files/docs，去「知识库」点重建索引",
                                Toast.LENGTH_LONG).show();
                        settings.refreshKb();
                    }
                });
            }
        }, "import-docs").start();
    }

    /** 下载推荐语音模型：直接进 files/models，下完自动选中，不用再手动挑文件。 */
    @Override
    public void downloadAsrModel() {
        String fileName = "ggml-small-q5_1.bin";
        String url = "https://hf-mirror.com/ggerganov/whisper.cpp/resolve/main/" + fileName;
        String altUrl = "https://huggingface.co/ggml-org/whisper.cpp/resolve/main/" + fileName;
        File dir = new File(getFilesDir(), "models");
        File dest = new File(dir, fileName);
        if (dest.exists() && dest.length() > 20L * 1024 * 1024) {
            prefs.setStr(Prefs.K_ASR_MODEL, dest.getAbsolutePath());
            prefs.setB(Prefs.K_ASR_ON, true);
            settings.refreshAudioInfo();
            Toast.makeText(this, "语音模型已在本地，直接启用", Toast.LENGTH_SHORT).show();
            return;
        }
        ModelDownload.start(this, url, altUrl, fileName, 20L * 1024 * 1024, false, "下载语音模型",
                "准备下载…\n" + fileName + "（约 190MB）",
                "也可以手动把 " + fileName + " 放进 Download 目录后用「选择 whisper 模型」导入",
                new ModelDownload.Done() {
                    @Override
                    public void onReady(File d) {
                        prefs.setStr(Prefs.K_ASR_MODEL, d.getAbsolutePath());
                        prefs.setB(Prefs.K_ASR_ON, true);
                        asr.unload();
                        asrLoadedPath = "";
                        settings.refreshAudioInfo();
                        Toast.makeText(MainActivity.this,
                                "语音模型已就位（" + Util.humanSize(d.length()) + "），🎤 可直接用",
                                Toast.LENGTH_LONG).show();
                    }
                });
    }

    /** 导入 whisper ggml 模型（.bin），落到 files/models，路径稳定。 */
    private void importAsrModel(final Uri uri) {
        ModelImport.copy(this, uri, "导入 whisper 模型", "正在导入语音模型…",
                ".bin", false, 20L * 1024 * 1024, false, new ModelImport.Done() {
                    @Override
                    public void onReady(File d, String warning) {
                        prefs.setStr(Prefs.K_ASR_MODEL, d.getAbsolutePath());
                        prefs.setB(Prefs.K_ASR_ON, true);
                        asr.unload();
                        asrLoadedPath = "";
                        settings.refreshAudioInfo();
                        Toast.makeText(MainActivity.this, "已导入语音模型 " + d.getName(),
                                Toast.LENGTH_LONG).show();
                    }
                });
    }

    @Override
    public void ttsPreview() {
        if (tts == null || !tts.isReady()) {
            Toast.makeText(this, "系统朗读还没就绪：" + (tts == null ? "未初始化" : tts.info()), Toast.LENGTH_LONG).show();
            return;
        }
        tts.setRate(prefs.ttsRate());
        tts.speak("你好，我是 AI 码匠。这是本地朗读测试，语速可以在设置里调。");
    }

    /** 选附件：图片复制进私有缓存（JNI 只能按路径读，content:// 读不了）；文本直接抽正文。 */
    /**
     * 把相册/文件里的图解码成位图，长边缩到 1280 再压 JPEG。
     * 纯 CPU 的视觉编码耗时基本随像素线性上升，缩一半像素就少一半等待；
     * 1280 长边对 3B 视觉模型识别文字/界面截图够用。失败返回 false，调用方退回原样拷贝。
     */
    private boolean saveScaled(Uri uri, File dest) {
        return Util.saveScaled(this, uri, dest);
    }

    private void attachFile(final Uri uri) {
        if (!prefs.allowAttach()) {
            Toast.makeText(this, "本地附件已关闭（设置 → 附件与隐私 → 允许把本地文件送进模型）", Toast.LENGTH_LONG).show();
            return;
        }
        final String mime;
        String m = "";
        try {
            m = String.valueOf(getContentResolver().getType(uri));
        } catch (Throwable ignored) {
        }
        mime = m;
        final String name = fileNameOf(uri);
        new Thread(new Runnable() {
            @Override
            public void run() {
                String err = "";
                String imgPath = null;
                String text = null;
                String voice = null;
                String audioPath = null;
                String videoPath = null;
                try {
                    if (mime.startsWith("image/")) {
                        String ext = ".jpg";
                        if (mime.contains("png")) ext = ".png";
                        else if (mime.contains("webp")) ext = ".webp";
                        else if (mime.contains("gif")) ext = ".gif";
                        File dir = new File(getCacheDir(), "attach");
                        if (!dir.exists()) dir.mkdirs();
                        // 清掉上一张，避免缓存越攒越大
                        File[] old = dir.listFiles();
                        if (old != null) for (File o : old) o.delete();
                        // 先尝试“解码 + 缩到长边 1280 + JPEG”，纯 CPU 视觉编码对像素很敏感，缩图能省一大截时间
                        File dest = new File(dir, "img" + System.currentTimeMillis() + ext);
                        boolean ok = saveScaled(uri, dest);
                        if (!ok) {
                            if (dest.exists()) dest.delete();
                            dest = new File(dir, "img" + System.currentTimeMillis() + ext);
                            InputStream in = getContentResolver().openInputStream(uri);
                            OutputStream out = new FileOutputStream(dest);
                            byte[] buf = new byte[65536];
                            int n;
                            while ((n = in.read(buf)) > 0) out.write(buf, 0, n);
                            out.close();
                            in.close();
                        }
                        imgPath = dest.getAbsolutePath();
                    } else if (mime.startsWith("video/")) {
                        // 视频：先落到 App 私有目录，提交时走 vid（抽帧 + 音轨转写 + 视觉描述）
                        String ext = ".mp4";
                        if (mime.contains("webm")) ext = ".webm";
                        else if (mime.contains("mkv")) ext = ".mkv";
                        else if (mime.contains("3gpp")) ext = ".3gp";
                        File dir = new File(getCacheDir(), "attach");
                        if (!dir.exists()) dir.mkdirs();
                        File d = new File(dir, "video" + System.currentTimeMillis() + ext);
                        InputStream in = getContentResolver().openInputStream(uri);
                        OutputStream out = new FileOutputStream(d);
                        byte[] buf = new byte[65536];
                        int n;
                        while ((n = in.read(buf)) > 0) out.write(buf, 0, n);
                        out.close();
                        in.close();
                        if (d.length() == 0) {
                            err = "视频读出来是空的";
                        } else {
                            videoPath = d.getAbsolutePath();
                        }
                    } else if (mime.startsWith("audio/")) {
                        // 音频：本地 whisper 转文字，再把文字交给模型（不上传、不联网）
                        if (!prefs.asrOn()) {
                            err = "语音功能在设置里关着（设置 → 音频处理 → 语音转写）";
                        } else if (!ensureAsr()) {
                            err = asr.lastError();
                        } else {
                            AudioDecode.Result r = AudioDecode.decodeUri(MainActivity.this, uri, 0);
                            String lang = prefs.asrLang();
                            voice = asr.transcribe(r.pcm16k, "auto".equalsIgnoreCase(lang) ? "" : lang,
                                    false, new Tuning(MainActivity.this).asrThreads());
                            if (r.note.length() > 0) App.append("debug_audio.txt", "[音频] " + r.note);
                            // 音频附件同样算“最近一段录音”：出纪要读的就是这个文件，
                            // 以前只有按下麦克风录的那条路会写，附件转写完点出纪要会说“还没有转写”。
                            if (voice != null && voice.trim().length() > 0) {
                                try {
                                    File nd = new File(getFilesDir(), "notes");
                                    if (!nd.exists()) nd.mkdirs();
                                    Util.writeText(new File(nd, "last_transcript.txt"), voice);
                                } catch (Throwable ignored) {
                                }
                            }
                            // 留一份原文件：模型支持原生音频理解时要直接喂音频，而不是文字
                            try {
                                File dir = new File(getCacheDir(), "attach");
                                if (!dir.exists()) dir.mkdirs();
                                String ln = name.toLowerCase(java.util.Locale.US);
                                // 扩展名优先看真实类型，不能只靠文件名：文件名可能是用户随便起的，
                                // 甚至根本没有扩展名，退回错的扩展名会让后面按格式判断的环节走岔。
                                String ext = ".m4a";
                                if (mime.contains("mpeg") || mime.contains("mp3")) ext = ".mp3";
                                else if (mime.contains("wav")) ext = ".wav";
                                else if (mime.contains("ogg") || mime.contains("opus")) ext = ".ogg";
                                else if (mime.contains("flac")) ext = ".flac";
                                else if (mime.contains("aac")) ext = ".aac";
                                else if (mime.contains("amr")) ext = ".amr";
                                else if (ln.lastIndexOf('.') > 0) ext = ln.substring(ln.lastIndexOf('.'));
                                File d = new File(dir, "audio" + System.currentTimeMillis() + ext);
                                InputStream in = getContentResolver().openInputStream(uri);
                                OutputStream out = new FileOutputStream(d);
                                byte[] buf = new byte[65536];
                                int n2;
                                while ((n2 = in.read(buf)) > 0) out.write(buf, 0, n2);
                                out.close();
                                in.close();
                                audioPath = d.getAbsolutePath();
                            } catch (Throwable ignored) {
                            }
                            if (voice.trim().length() == 0) {
                                voice = null;
                                err = "没识别出文字：" + asr.lastError();
                            }
                        }
                    } else {
                        InputStream in = getContentResolver().openInputStream(uri);
                        java.io.ByteArrayOutputStream bo = new java.io.ByteArrayOutputStream();
                        byte[] buf = new byte[65536];
                        int n;
                        long total = 0;
                        while ((n = in.read(buf)) > 0 && total < 3L * 1024 * 1024) {
                            bo.write(buf, 0, n);
                            total += n;
                        }
                        in.close();
                        text = bo.toString("UTF-8");
                        if (text.length() > 120000) {
                            text = text.substring(0, 120000) + "\n…（已截断，原文件更大）";
                        }
                        if (text.trim().length() == 0) err = "这个文件读不出文本";
                    }
                } catch (Throwable t) {
                    err = String.valueOf(t.getMessage());
                }
                final String errf = err;
                final String imgf = imgPath;
                final String txtf = text;
                final String voicef = voice;
                final String audiof = audioPath;
                final String videof = videoPath;
                runOnUiThread(new Runnable() {
                    @Override
                    public void run() {
                        if (errf.length() > 0) {
                            Toast.makeText(MainActivity.this, "附件读取失败：" + errf, Toast.LENGTH_LONG).show();
                            return;
                        }
                        if (imgf != null) {
                            chat.attachImage(imgf, name);
                            if (!engine.hasVision()) {
                                Toast.makeText(MainActivity.this,
                                        "图片已挂上，但视觉还没就绪（设置页选 mmproj 并开开关）", Toast.LENGTH_LONG).show();
                            }
                        } else if (voicef != null) {
                            chat.attachAudio(name, voicef, audiof);
                            chat.note("🎵 已本地转写「" + name + "」：" + voicef);
                            Toast.makeText(MainActivity.this, "音频已本地转成文字，直接发送即可交给模型", Toast.LENGTH_SHORT).show();
                        } else if (videof != null) {
                            chat.attachVideo(name, videof);
                            Toast.makeText(MainActivity.this, "视频已挂上，发送后自动抽帧 + 转写音轨（本地执行）", Toast.LENGTH_SHORT).show();
                        } else {
                            chat.attachText(name, txtf);
                        }
                    }
                });
            }
        }, "attach-read").start();
    }

    private String fileNameOf(Uri uri) {
        return Util.fileNameOf(this, uri);
    }

    // ------------------------------------------------------------- 会话持久化

    private void restoreChat() {
        sessionsUi().restore();
    }

    private void saveChat() {
        sessionsUi().save();
    }

    // ------------------------------------------------------------- 多会话切换 / 单独删除

    private void newSession() {
        sessionsUi().newSession();
    }

    private void showSessions() {
        sessionsUi().show();
    }

    private void switchSession(String id) {
        sessionsUi().switchTo(id);
    }

    private void confirmDeleteSession(SessionStore.Item it, AlertDialog parent) {
        sessionsUi().delete(it, parent);
    }

    @Override
    protected void onPause() {
        super.onPause();
        saveChat();
        // 长任务还在跑：切出去/锁屏时挂前台服务，别让系统把进程回收掉
        if (agent != null && agent.isBusy()) {
            TaskService.start(this, "正在推理 / 联网研究，完成后自动停止");
            App.append("debug_pipeline.txt", "[前台服务] 开始（任务进行中）");
        }
    }

    @Override
    protected void onResume() {
        super.onResume();
        getWindow().addFlags(WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON);
        if (TaskService.isRunning()) {
            TaskService.stop(this);
            App.append("debug_pipeline.txt", "[前台服务] 停止（回到前台）");
        }
    }

    @Override
    protected void onDestroy() {
        if (cur == this) cur = null;
        super.onDestroy();
        try {
            if (localApi != null) localApi.stop();
        } catch (Throwable ignored) {
        }
        try {
            if (recorder != null && recorder.isRecording()) recorder.stop();
        } catch (Throwable ignored) {
        }
        try {
            if (duplex != null) duplex.stop();
        } catch (Throwable ignored) {
        }
        try {
            asr.unload();
        } catch (Throwable ignored) {
        }
        try {
            if (tts != null) tts.shutdown();
        } catch (Throwable ignored) {
        }
        try {
            engine.unload();
        } catch (Throwable ignored) {
        }
    }

    @Override
    public void onBackPressed() {
        if (tab != 0) {
            switchTab(0);
            return;
        }
        super.onBackPressed();
    }
}
