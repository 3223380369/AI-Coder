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
    private HttpServer httpApi;
    private boolean httpLanBound = false;
    private final Object httpLock = new Object();
    /** true 表示当前模型是「为 API 加载的」：空闲时可以卸，不影响 App 内对话的下一次加载。 */
    private volatile boolean httpLoadedOnly = false;
    private static final int REQ_MIC = 3001;
    private static final int REQ_BK_EXPORT = 3101;
    private static final int REQ_BK_IMPORT = 3102;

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
                requestPermissions(new String[]{android.Manifest.permission.POST_NOTIFICATIONS}, 3002);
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
        tts = new Tts(this, new Tts.State() {
            @Override
            public void onTtsReady(boolean ok, String engineInfo) {
                if (settings != null) settings.setTtsInfo((ok ? "可用 · " : "不可用 · ") + engineInfo);
            }
        });
        tts.setRate(prefs.ttsRate());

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
        if (url == null || url.length() == 0) return "网页";
        try {
            String s = url.replaceFirst("^https?://", "");
            int cut = s.indexOf('/');
            if (cut > 0) s = s.substring(0, cut);
            return s;
        } catch (Throwable t) {
            return "网页";
        }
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
        if (n.toLowerCase().endsWith(".gguf")) n = n.substring(0, n.length() - 5);
        if (n.length() > 20) n = n.substring(0, 20) + "…";
        if (agent != null && agent.isBusy()) return "🧠 " + n + " · 推理中…";
        if (engine.isLoaded()) {
            String s = "🧠 " + n + " · 已就绪 · ctx " + prefs.i(Prefs.K_CTX, 16384)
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

    @Override
    public void pickGgufFile() {
        startPicker(REQ_GGUF, null);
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
        final TextView msg = new TextView(this);
        msg.setText("正在导入 " + role + " 模型…\n" + fileNameOf(uri));
        msg.setTextColor(getResources().getColor(R.color.text));
        msg.setTextSize(13f);
        msg.setPadding(Util.dp(this, 20), Util.dp(this, 16), Util.dp(this, 20), Util.dp(this, 16));
        final AlertDialog dlg = new AlertDialog.Builder(this)
                .setTitle("导入子智能体模型")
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
                            Toast.makeText(MainActivity.this, "导入失败：" + errf, Toast.LENGTH_LONG).show();
                            return;
                        }
                        prefs.setStr("sub_" + role + "_path", destf.getAbsolutePath());
                        if (settings != null) settings.setSubPath(role, destf.getAbsolutePath());
                        Toast.makeText(MainActivity.this,
                                role + " 已导入：" + destf.getName() + "（" + Util.humanSize(destf.length()) + "）",
                                Toast.LENGTH_LONG).show();
                    }
                });
            }
        }, "sub-import").start();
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
        final File dir = new File(getFilesDir(), "models");
        if (!dir.exists()) dir.mkdirs();
        final File dest = new File(dir, fileName);
        final TextView msg = new TextView(this);
        msg.setTextColor(getResources().getColor(R.color.text));
        msg.setTextSize(13f);
        msg.setPadding(Util.dp(this, 20), Util.dp(this, 16), Util.dp(this, 20), Util.dp(this, 16));
        msg.setText("准备下载…\n" + fileName);
        final AlertDialog dlg = new AlertDialog.Builder(this)
                .setTitle("下载模型")
                .setView(msg)
                .setCancelable(false)
                .setNegativeButton("后台继续", null)
                .create();
        dlg.show();

        new Thread(new Runnable() {
            @Override
            public void run() {
                boolean ok = false;
                String err = "";
                File tmp = new File(dir, fileName + ".part");
                try {
                    Util.download(url, tmp, new Util.Progress() {
                        @Override
                        public void onProgress(final long done, final long total) {
                            runOnUiThread(new Runnable() {
                                @Override
                                public void run() {
                                    String pct = total > 0 ? (done * 100 / total) + "%" : "";
                                    msg.setText(pct + "  " + Util.humanSize(done)
                                            + (total > 0 ? " / " + Util.humanSize(total) : "")
                                            + "\n" + fileName);
                                }
                            });
                        }
                    });
                    if (tmp.length() < 1024 * 1024) {
                        err = "文件过小，可能下载失败";
                    } else if (!Gguf.isGguf(tmp)) {
                        // 镜像站偶尔会给个 HTML 错误页 / 半截文件；名字对了但头不对，不能直接设为模型
                        err = "文件头不是 GGUF（可能被镜像站替换或截断）";
                    } else if (!tmp.renameTo(dest)) {
                        err = "无法保存到目标路径";
                    } else {
                        ok = true;
                    }
                    if (!ok && tmp.exists()) tmp.delete();
                } catch (Throwable t) {
                    err = String.valueOf(t.getMessage());
                }
                final boolean okf = ok;
                final String errf = err;
                runOnUiThread(new Runnable() {
                    @Override
                    public void run() {
                        try {
                            dlg.dismiss();
                        } catch (Throwable ignored) {
                        }
                        if (okf) {
                            engine.unload();
                            loadedPath = "";
                            prefs.setStr(Prefs.K_MODEL_PATH, dest.getAbsolutePath());
                            prefs.setStr(Prefs.K_MODE, "local");
                            settings.rebuildInfo();
                            updateStatus();
                            Toast.makeText(MainActivity.this, "模型已就绪，回到对话页开始使用",
                                    Toast.LENGTH_LONG).show();
                        } else {
                            Toast.makeText(MainActivity.this, "下载失败：" + errf, Toast.LENGTH_LONG).show();
                        }
                    }
                });
            }
        }, "model-download").start();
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
        try {
            boolean on = prefs.b("http_on", false);
            int port = prefs.i("http_port", 11434);
            if (!on) {
                if (httpApi != null) {
                    httpApi.stop();
                    httpApi = null;
                }
                if (settings != null) settings.setHttpStatus("已关闭");
                return;
            }
            boolean lan = prefs.b("http_lan", false);
            if (httpApi == null || !httpApi.isRunning() || httpApi.port() != port || httpLanBound != lan) {
                if (httpApi != null) httpApi.stop();
                httpApi = new HttpServer(this, new HttpServer.Llm() {
                    @Override
                    public String modelName() {
                        String p = prefs.modelPath();
                        if (p == null || p.length() == 0) return "";
                        return new File(p).getName().replace(".gguf", "");
                    }

                    @Override
                    public String chat(String sys, String user, int maxTok) throws Exception {
                        return httpChat(sys, user, maxTok);
                    }

                    @Override
                    public boolean idleUnload() {
                        return httpIdleUnload();
                    }
                });
                boolean noToken = prefs.str("http_token", "").length() == 0;
                boolean ok = httpApi.start(port, lan);
                httpLanBound = lan;
                if (settings != null) {
                    settings.setHttpStatus(ok ? "运行中 · " + (lan ? "0.0.0.0" : "127.0.0.1") + ":" + port
                            + (lan && noToken ? " · ⚠ 未设 token，同网段可直连" : "")
                            : "启动失败（端口被占？看 files/debug_http.txt）");
                }
            } else if (settings != null) {
                settings.setHttpStatus("运行中 · " + (lan ? "0.0.0.0" : "127.0.0.1") + ":" + port
                        + (lan && prefs.str("http_token", "").length() == 0 ? " · ⚠ 未设 token" : ""));
            }
        } catch (Throwable t) {
            App.append("debug_http.txt", "[HTTP] 启停异常 " + t);
        }
    }

    /** API 请求的推理入口：和 App 内对话共用一份已加载模型，避免两份权重抢内存。 */
    private String httpChat(String sys, String user, int maxTok) throws Exception {
        if (agent != null && agent.isBusy()) {
            throw new HttpServer.ApiError("BUSY", 503, "App 内正在对话，稍后再试");
        }
        synchronized (httpLock) {
            String path = prefs.modelPath();
            if (path == null || path.length() == 0 || !new File(path).exists()) {
                throw new HttpServer.ApiError("NO_MODEL", 404, "没有选中的模型文件");
            }
            if (!engine.isLoaded() || !path.equals(loadedPath)) {
                engine.unload();
                loadedPath = "";
                long needMb = Math.max(300, new File(path).length() / (1024 * 1024)
                        + (long) prefs.i(Prefs.K_CTX, 16384) / 1024 * 24);
                if (new DeviceProfile(this).availMb < needMb) {
                    throw new HttpServer.ApiError("OOM", 507,
                            "可用内存 " + new DeviceProfile(this).availMb + "MB，装不下约 " + needMb + "MB（权重+KV）");
                }
                if (!engine.load(path, prefs.i(Prefs.K_CTX, 16384), prefs.i(Prefs.K_THREADS, 6))) {
                    throw new HttpServer.ApiError("LOAD_FAIL", 500, "模型加载失败：" + engine.getLastError());
                }
                loadedPath = path;
                httpLoadedOnly = true;
            }
            String[] roles = {"system", "user"};
            String[] contents = {sys == null ? "你是一个本地助手，回答简洁准确。" : sys, user};
            String prompt = engine.formatChat(roles, contents, true);
            int mt = Math.max(16, maxTok);
            engine.start(prompt, null, mt, prefs.f(Prefs.K_TEMP, 0.7f), prefs.f(Prefs.K_TOPP, 0.9f), 20,
                    prefs.f(Prefs.K_REPEAT, 1.1f), prefs.i(Prefs.K_SEED, 42));
            int capMs = new Tuning(prefs, new DeviceProfile(this)).genTimeoutMs();
            long deadline = capMs <= 0 ? Long.MAX_VALUE : System.currentTimeMillis() + capMs;
            while (engine.isRunning() && System.currentTimeMillis() < deadline) {
                try {
                    Thread.sleep(120);
                } catch (InterruptedException ignored) {
                }
            }
            String out = engine.poll();
            if (engine.isRunning()) engine.cancel();
            return out == null ? "" : out;
        }
    }

    /** 空闲看门狗回调：只卸「为 API 加载」的那一份，App 内刚用过的不动。 */
    private boolean httpIdleUnload() {
        if (!httpLoadedOnly) return false;
        if (agent != null && agent.isBusy()) return false;
        synchronized (httpLock) {
            if (!httpLoadedOnly || !engine.isLoaded()) return false;
            String name = loadedPath;
            engine.unload();
            loadedPath = "";
            httpLoadedOnly = false;
            App.append("debug_http.txt", "[HTTP] 空闲卸载：" + name);
            if (settings != null) settings.setHttpStatus("运行中 · 模型已空闲卸载（下次请求自动重载）");
            updateStatus();
            return true;
        }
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
                        if (!name.toLowerCase().endsWith(".gguf")) name = name + ".gguf";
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
                                if (destf != null && errf.startsWith("这不是 GGUF")) {
                                    try { destf.delete(); } catch (Throwable ignored) { }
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
        final TextView msg = new TextView(this);
        msg.setText(forAudio ? "正在导入音频投影器…" : "正在导入视觉投影器…");
        msg.setTextColor(getResources().getColor(R.color.text));
        msg.setPadding(Util.dp(this, 20), Util.dp(this, 16), Util.dp(this, 20), Util.dp(this, 16));
        final AlertDialog dlg = new AlertDialog.Builder(this)
                .setTitle(forAudio ? "导入音频 mmproj" : "导入 mmproj").setView(msg).setCancelable(false).create();
        dlg.show();
        new Thread(new Runnable() {
            @Override
            public void run() {
                String err = "";
                File dest = null;
                try {
                    String name = fileNameOf(uri);
                    if (!name.toLowerCase().endsWith(".gguf")) name = name + ".gguf";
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
                    if (done < 4 * 1024 * 1024) err = "文件只有 " + Util.humanSize(done)
                            + "，mmproj 一般 400M~1.5G，可能选错了";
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
                        // 只认真 GGUF：改后缀的 APK/压缩包一律不收，否则挂载时报错还看不出原因
                        if (destf != null && !Gguf.isGguf(destf)) {
                            String why = Gguf.rejectReason(destf);
                            try { destf.delete(); } catch (Throwable ignored) { }
                            Toast.makeText(MainActivity.this,
                                    "这不是 GGUF 模型文件：" + why
                                            + "\n（已删除刚复制的那份，原文件没动）", Toast.LENGTH_LONG).show();
                            return;
                        }
                        if (errf.length() > 0 && destf == null) {
                            Toast.makeText(MainActivity.this, "导入失败：" + errf, Toast.LENGTH_LONG).show();
                            return;
                        }
                        if (destf != null) {
                            if (forAudio) {
                                prefs.setStr(Prefs.K_AUDIO_MMPROJ, destf.getAbsolutePath());
                            } else {
                                prefs.setStr(Prefs.K_MMPROJ, destf.getAbsolutePath());
                                prefs.setB(Prefs.K_VISION, true);
                            }
                            // 换投影器必须重挂：旧 mctx 还指向上一个文件
                            engine.unload();
                            loadedPath = "";
                            settings.rebuildInfo();
                            updateStatus();
                        }
                        if (errf.length() > 0) {
                            Toast.makeText(MainActivity.this, errf, Toast.LENGTH_LONG).show();
                        } else {
                            Toast.makeText(MainActivity.this, forAudio
                                    ? "已导入音频投影器，发带音频的消息会重新加载并挂上"
                                    : "已导入 mmproj，发一句话会重新加载并挂上", Toast.LENGTH_LONG).show();
                        }
                    }
                });
            }
        }, "mmproj-import").start();
    }

    @Override
    public void pickAudioMmproj() {
        startPicker(REQ_AUDIO_MP, null);
    }

    /** 下载 Omni 音频投影器：ModelScope 直链，支持 Range 多线程，进度可看，下完自动选中。 */
    @Override
    public void downloadAudioMmproj() {
        final String url = "https://modelscope.cn/api/v1/models/ggml-org/Qwen2.5-Omni-3B-GGUF/repo"
                + "?Revision=master&FilePath=mmproj-Qwen2.5-Omni-3B-Q8_0.gguf";
        final String fileName = "mmproj-Qwen2.5-Omni-3B-Q8_0.gguf";
        final File dir = new File(getFilesDir(), "models");
        if (!dir.exists()) dir.mkdirs();
        final File dest = new File(dir, fileName);
        if (dest.exists() && dest.length() > 100L * 1024 * 1024) {
            prefs.setStr(Prefs.K_AUDIO_MMPROJ, dest.getAbsolutePath());
            settings.refreshAudioInfo();
            Toast.makeText(this, "音频投影器已在本地，直接选中", Toast.LENGTH_SHORT).show();
            return;
        }
        final TextView msg = new TextView(this);
        msg.setTextColor(getResources().getColor(R.color.text));
        msg.setTextSize(13f);
        msg.setPadding(Util.dp(this, 20), Util.dp(this, 16), Util.dp(this, 20), Util.dp(this, 16));
        msg.setText("准备下载…\n" + fileName + "（约 1.5GB）");
        final AlertDialog dlg = new AlertDialog.Builder(this)
                .setTitle("下载音频投影器").setView(msg).setCancelable(false)
                .setNegativeButton("后台继续", null).create();
        dlg.show();
        new Thread(new Runnable() {
            @Override
            public void run() {
                boolean ok = false;
                String err = "";
                File tmp = new File(dir, fileName + ".part");
                try {
                    Util.download(url, tmp, new Util.Progress() {
                        @Override
                        public void onProgress(final long done, final long total) {
                            final String t = "下载中 " + Util.humanSize(done)
                                    + (total > 0 ? " / " + Util.humanSize(total) : "");
                            runOnUiThread(new Runnable() {
                                @Override
                                public void run() {
                                    msg.setText(t);
                                }
                            });
                        }
                    });
                    if (tmp.length() > 100L * 1024 * 1024) {
                        if (!Gguf.isGguf(tmp)) {
                            err = "文件头不是 GGUF，投影器不可用";
                        } else {
                            if (dest.exists()) dest.delete();
                            if (tmp.renameTo(dest)) ok = true;
                            else err = "改名失败";
                        }
                    } else {
                        err = "下载不完整（" + Util.humanSize(tmp.length()) + "）";
                    }
                    if (!ok && tmp.exists()) tmp.delete();
                } catch (Throwable t) {
                    err = String.valueOf(t.getMessage());
                }
                final boolean okf = ok;
                final String errf = err;
                runOnUiThread(new Runnable() {
                    @Override
                    public void run() {
                        try {
                            dlg.dismiss();
                        } catch (Throwable ignored) {
                        }
                        if (!okf) {
                            Toast.makeText(MainActivity.this, "下载失败：" + errf, Toast.LENGTH_LONG).show();
                            return;
                        }
                        prefs.setStr(Prefs.K_AUDIO_MMPROJ, dest.getAbsolutePath());
                        engine.unload();
                        loadedPath = "";
                        settings.rebuildInfo();
                        Toast.makeText(MainActivity.this, "音频投影器已就绪，勾上「音频直接喂给模型」即可", Toast.LENGTH_LONG).show();
                    }
                });
            }
        }, "audio-mmproj-dl").start();
    }

    // ------------------------------------------------------------- 音频：录音 → 本地转写 → 进对话

    /** 🎤：没在录就开始，正在录就停下并转写。 */
    @Override
    public void micToggle() {
        if (chat.isRecording()) {
            stopAndTranscribe();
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
        startRecording();
    }

    @Override
    public void onRequestPermissionsResult(int code, String[] perms, int[] results) {
        super.onRequestPermissionsResult(code, perms, results);
        if (code == REQ_MIC) {
            boolean ok = results != null && results.length > 0
                    && results[0] == android.content.pm.PackageManager.PERMISSION_GRANTED;
            if (ok) {
                startRecording();
            } else {
                Toast.makeText(this, "没有麦克风权限，录不了音", Toast.LENGTH_LONG).show();
            }
        }
    }

    private void startRecording() {
        File dir = new File(getCacheDir(), "attach");
        if (!dir.exists()) dir.mkdirs();
        File f = new File(dir, "rec" + System.currentTimeMillis() + ".wav");
        boolean ok = recorder.start(f, 180, new Recorder.Level() {
            @Override
            public void onLevel(final float rms, final int seconds) {
                chat.setMicState(seconds > 0 || rms > 0, seconds, rms);
            }
        });
        if (!ok) {
            Toast.makeText(this, "录音失败：" + recorder.lastError(), Toast.LENGTH_LONG).show();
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
        Toast.makeText(this, "开始录音，再点 🎤 结束并本地转写（最长 3 分钟）", Toast.LENGTH_SHORT).show();
    }

    /** 停录音 → 16k 单声道 → whisper → 写进输入框（用户可改再发）。 */
    private void stopAndTranscribe() {
        final File f = recorder.file();
        final int secs = recorder.seconds();
        recorder.stop();
        chat.setMicState(false, 0, 0);
        if (f == null || !f.exists() || f.length() < 44 + 16000) {
            Toast.makeText(this, "这段太短（不到 0.5 秒），没送进识别", Toast.LENGTH_SHORT).show();
            return;
        }
        Toast.makeText(this, "录音结束（" + secs + "s），正在本地转写…", Toast.LENGTH_SHORT).show();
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
                        + " · " + ms + "ms · err=" + ee);
                runOnUiThread(new Runnable() {
                    @Override
                    public void run() {
                        if (tt.trim().length() == 0) {
                            Toast.makeText(MainActivity.this, "没识别出文字：" + ee, Toast.LENGTH_LONG).show();
                            return;
                        }
                        if (prefs.audioNative() && engine.hasAudio()) {
                            // 模型自己会听：把录音挂成音频附件，发送时音频直接进模型（转写只作参考）
                            chat.attachAudio("录音.wav", tt, f.getAbsolutePath());
                            chat.note("🎤 录音已挂上（模型原生音频），转写参考：" + tt);
                        } else {
                            chat.prefill(tt);
                            chat.note("🎤 已本地转写（" + (ms / 1000.0) + "s，模型 " + asr.threads() + " 线程）：" + tt);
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
        final File f = new File(getFilesDir(), name);
        String text;
        if (!f.exists() || f.length() == 0) {
            text = "（还没有内容：" + name + "）\n\n发一条消息或运行自检命令后这里就会有记录。";
        } else {
            try {
                java.io.RandomAccessFile raf = new java.io.RandomAccessFile(f, "r");
                long keep = 60L * 1024;
                long start = Math.max(0, raf.length() - keep);
                raf.seek(start);
                byte[] b = new byte[(int) (raf.length() - start)];
                raf.readFully(b);
                raf.close();
                text = new String(b, "UTF-8");
                if (start > 0) text = "…（只显示最后 60K）\n" + text;
            } catch (Throwable t) {
                text = "读取失败：" + t;
            }
        }
        final String shown = text;
        TextView tv = new TextView(this);
        tv.setText(shown);
        tv.setTextSize(11f);
        tv.setTextColor(getResources().getColor(R.color.text));
        tv.setPadding(Util.dp(this, 14), Util.dp(this, 10), Util.dp(this, 14), Util.dp(this, 10));
        ScrollView sv = new ScrollView(this);
        sv.addView(tv);
        new AlertDialog.Builder(this)
                .setTitle(name + " · " + Util.humanSize(f.length()))
                .setView(sv)
                .setPositiveButton("关闭", null)
                .setNeutralButton("复制全部", new AlertDialog.OnClickListener() {
                    @Override
                    public void onClick(android.content.DialogInterface d, int w) {
                        android.content.ClipboardManager cm = (android.content.ClipboardManager)
                                getSystemService(CLIPBOARD_SERVICE);
                        if (cm != null) cm.setPrimaryClip(
                                android.content.ClipData.newPlainText(name, shown));
                        Toast.makeText(MainActivity.this, "已复制，可粘贴到任何地方", Toast.LENGTH_SHORT).show();
                    }
                })
                .show();
    }

    @Override
    public void clearLogs() {
        String[] names = {"debug_pipeline.txt", "debug_search.txt", "debug_evidence.txt",
                "debug_audio.txt", "debug_video.txt", "debug_http.txt", "debug_backup.txt",
                "debug_kb.txt", "debug_dedup.txt", "debug_ledger.txt", "debug_guard.txt",
                "debug_selfcheck.txt", "boot.txt", "crash.txt", "netdiag.txt"};
        int n = 0;
        for (String s : names) {
            File f = new File(getFilesDir(), s);
            if (f.exists() && f.delete()) n++;
        }
        Toast.makeText(this, "已清空 " + n + " 个日志文件", Toast.LENGTH_SHORT).show();
    }

    /** 只清对话：界面 + 内存历史 + chat.json。模型、设置、工作区都不动。 */
    @Override
    public void clearChatHistory() {
        chat.clear();
        agent.clearHistory();
        forceSaveEmpty = true;
        saveChat();
        forceSaveEmpty = false;
        chat.note("已清空当前对话");
        Toast.makeText(this, "当前对话已清空（其他历史会话保留）", Toast.LENGTH_SHORT).show();
    }

    /** 清空工作区里的文件（README 会在下次进入工作区时自动重建）。 */
    @Override
    public void clearWorkspace() {
        int n = 0;
        File[] fs = ws.dir().listFiles();
        if (fs != null) {
            for (File f : fs) {
                if (f.isDirectory()) {
                    deleteTree(f);
                    n++;
                } else if (f.delete()) {
                    n++;
                }
            }
        }
        editor.refreshFilesOnly();
        Toast.makeText(this, "工作区已清空（" + n + " 项）", Toast.LENGTH_SHORT).show();
    }

    private void deleteTree(File f) {
        File[] fs = f.listFiles();
        if (fs != null) for (File c : fs) deleteTree(c);
        f.delete();
    }

    /** 一键清空历史信息：对话 + 日志 + 工作区，模型与设置保留。 */
    @Override
    public void factoryReset() {
        chat.clear();
        agent.clearHistory();
        saveChat();
        File chatJson = new File(getFilesDir(), "chat.json");
        if (chatJson.exists()) chatJson.delete();
        clearLogs();
        clearWorkspace();
        editor.refreshFilesOnly();
        chat.note("🧹 已清空历史信息：对话 / 日志 / 工作区（模型与设置保留）");
    }

    @Override
    public String dataSummary() {
        long logs = 0;
        String[] names = {"debug_pipeline.txt", "debug_search.txt", "debug_evidence.txt",
                "debug_audio.txt", "debug_video.txt", "debug_http.txt", "debug_backup.txt",
                "debug_kb.txt", "debug_dedup.txt", "debug_ledger.txt", "debug_guard.txt",
                "debug_selfcheck.txt", "boot.txt", "crash.txt", "netdiag.txt"};
        for (String s : names) {
            File f = new File(getFilesDir(), s);
            if (f.exists()) logs += f.length();
        }
        int files = ws.names().length;
        return "对话 " + agent.history().size() + " 条 · 日志 " + Util.humanSize(logs)
                + " · 工作区 " + files + " 个文件";
    }

    @Override
    public void speakAnswer(String text) {
        if (!prefs.ttsOn()) return;
        if (tts == null || !tts.isReady()) {
            App.append("debug_audio.txt", "[TTS] 未就绪 · " + (tts == null ? "null" : tts.info()));
            return;
        }
        tts.setRate(prefs.ttsRate());
        boolean spoke = tts.speak(text);
        App.append("debug_audio.txt", "[TTS] speak=" + spoke + " · " + tts.info() + " · rate=" + prefs.ttsRate());
        if (spoke) chat.note("🔊 正在朗读本次回答");
    }

    @Override
    public void stopSpeak() {
        if (tts != null && tts.isSpeaking()) tts.stop();
    }

    @Override
    public void pickAsrModel() {
        startPicker(REQ_ASR, new String[]{"application/octet-stream", "*/*"});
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
        final String url = "https://hf-mirror.com/ggerganov/whisper.cpp/resolve/main/ggml-small-q5_1.bin";
        final String fileName = "ggml-small-q5_1.bin";
        final File dir = new File(getFilesDir(), "models");
        if (!dir.exists()) dir.mkdirs();
        final File dest = new File(dir, fileName);
        if (dest.exists() && dest.length() > 20L * 1024 * 1024) {
            prefs.setStr(Prefs.K_ASR_MODEL, dest.getAbsolutePath());
            prefs.setB(Prefs.K_ASR_ON, true);
            settings.refreshAudioInfo();
            Toast.makeText(this, "语音模型已在本地，直接启用", Toast.LENGTH_SHORT).show();
            return;
        }
        final TextView msg = new TextView(this);
        msg.setTextColor(getResources().getColor(R.color.text));
        msg.setTextSize(13f);
        msg.setPadding(Util.dp(this, 20), Util.dp(this, 16), Util.dp(this, 20), Util.dp(this, 16));
        msg.setText("准备下载…\n" + fileName + "（约 190MB）");
        final AlertDialog dlg = new AlertDialog.Builder(this)
                .setTitle("下载语音模型").setView(msg).setCancelable(false)
                .setNegativeButton("后台继续", null).create();
        dlg.show();
        new Thread(new Runnable() {
            @Override
            public void run() {
                boolean ok = false;
                String err = "";
                File tmp = new File(dir, fileName + ".part");
                try {
                    Util.download(url, tmp, new Util.Progress() {
                        @Override
                        public void onProgress(final long done, final long total) {
                            runOnUiThread(new Runnable() {
                                @Override
                                public void run() {
                                    String pct = total > 0 ? (done * 100 / total) + "%" : "";
                                    msg.setText(pct + "  " + Util.humanSize(done)
                                            + (total > 0 ? " / " + Util.humanSize(total) : "") + "\n" + fileName);
                                }
                            });
                        }
                    });
                } catch (Throwable t) {
                    err = String.valueOf(t.getMessage());
                }
                // 镜像站被限流/超时：换官方源再试一次，别让“下载推荐”因为一个域名挂掉就彻底不可用
                if (tmp.length() < 20L * 1024 * 1024) {
                    if (tmp.exists()) tmp.delete();
                    try {
                        final String alt = "https://huggingface.co/ggml-org/whisper.cpp/resolve/main/" + fileName;
                        err = "";
                        Util.download(alt, tmp, new Util.Progress() {
                            @Override
                            public void onProgress(final long done, final long total) {
                                runOnUiThread(new Runnable() {
                                    @Override
                                    public void run() {
                                        String pct = total > 0 ? (done * 100 / total) + "%" : "";
                                        msg.setText("备用源 " + pct + "  " + Util.humanSize(done) + "\n" + fileName);
                                    }
                                });
                            }
                        });
                    } catch (Throwable t) {
                        err = String.valueOf(t.getMessage());
                    }
                }
                try {
                    if (tmp.length() < 20L * 1024 * 1024) {
                        err = "文件过小（" + Util.humanSize(tmp.length()) + "），可能被拦截；"
                                + "也可以手动把 ggml-small-q5_1.bin 放进 Download 目录后用「选择 whisper 模型」导入";
                    } else if (!tmp.renameTo(dest)) {
                        err = "无法保存到目标路径";
                    } else {
                        ok = true;
                    }
                } catch (Throwable t) {
                    err = String.valueOf(t.getMessage());
                }
                final boolean okf = ok;
                final String errf = err;
                runOnUiThread(new Runnable() {
                    @Override
                    public void run() {
                        try {
                            dlg.dismiss();
                        } catch (Throwable ignored) {
                        }
                        if (okf) {
                            prefs.setStr(Prefs.K_ASR_MODEL, dest.getAbsolutePath());
                            prefs.setB(Prefs.K_ASR_ON, true);
                            asr.unload();
                            asrLoadedPath = "";
                            settings.refreshAudioInfo();
                            Toast.makeText(MainActivity.this,
                                    "语音模型已就位（" + Util.humanSize(dest.length()) + "），🎤 可直接用", Toast.LENGTH_LONG).show();
                        } else {
                            Toast.makeText(MainActivity.this, "下载失败：" + errf, Toast.LENGTH_LONG).show();
                        }
                    }
                });
            }
        }, "asr-download").start();
    }

    /** 导入 whisper ggml 模型（.bin），落到 files/models，路径稳定。 */
    private void importAsrModel(final Uri uri) {
        final TextView msg = new TextView(this);
        msg.setText("正在导入语音模型…");
        msg.setTextColor(getResources().getColor(R.color.text));
        msg.setPadding(Util.dp(this, 20), Util.dp(this, 16), Util.dp(this, 20), Util.dp(this, 16));
        final AlertDialog dlg = new AlertDialog.Builder(this)
                .setTitle("导入 whisper 模型").setView(msg).setCancelable(false).create();
        dlg.show();
        new Thread(new Runnable() {
            @Override
            public void run() {
                String err = "";
                File dest = null;
                try {
                    String name = fileNameOf(uri);
                    if (!name.toLowerCase().endsWith(".bin")) name = name + ".bin";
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
                    if (done < 20 * 1024 * 1024) err = "只有 " + Util.humanSize(done) + "，whisper 模型一般 30M~1.5G，可能选错";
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
                        if (destf != null && errf.length() == 0) {
                            prefs.setStr(Prefs.K_ASR_MODEL, destf.getAbsolutePath());
                            prefs.setB(Prefs.K_ASR_ON, true);
                            asr.unload();
                            asrLoadedPath = "";
                            settings.refreshAudioInfo();
                            Toast.makeText(MainActivity.this, "已导入语音模型 " + destf.getName(), Toast.LENGTH_LONG).show();
                        } else {
                            Toast.makeText(MainActivity.this, "导入失败：" + errf, Toast.LENGTH_LONG).show();
                        }
                    }
                });
            }
        }, "asr-import").start();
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
        try {
            BitmapFactory.Options b = new BitmapFactory.Options();
            b.inJustDecodeBounds = true;
            InputStream in = getContentResolver().openInputStream(uri);
            BitmapFactory.decodeStream(in, null, b);
            in.close();
            if (b.outWidth <= 0 || b.outHeight <= 0) return false;
            int longSide = Math.max(b.outWidth, b.outHeight);
            int sample = 1;
            while (longSide / sample > 2048) sample *= 2;
            BitmapFactory.Options o = new BitmapFactory.Options();
            o.inSampleSize = sample;
            in = getContentResolver().openInputStream(uri);
            Bitmap bm = BitmapFactory.decodeStream(in, null, o);
            in.close();
            if (bm == null) return false;
            int w = bm.getWidth(), h = bm.getHeight();
            float k = Math.min(1f, 1280f / Math.max(w, h));
            Bitmap scaled = bm;
            if (k < 1f) {
                scaled = Bitmap.createScaledBitmap(bm, Math.max(1, (int) (w * k)),
                        Math.max(1, (int) (h * k)), true);
                if (scaled != bm) bm.recycle();
            }
            FileOutputStream fo = new FileOutputStream(dest);
            scaled.compress(Bitmap.CompressFormat.JPEG, 90, fo);
            fo.close();
            if (scaled != bm) scaled.recycle();
            return dest.length() > 0;
        } catch (Throwable t) {
            return false;
        }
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
                            // 留一份原文件：模型支持原生音频理解时要直接喂音频，而不是文字
                            try {
                                File dir = new File(getCacheDir(), "attach");
                                if (!dir.exists()) dir.mkdirs();
                                String ln = name.toLowerCase(java.util.Locale.US);
                                String ext = ln.contains(".") ? ln.substring(ln.lastIndexOf('.')) : ".m4a";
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
        String name = "model.gguf";
        try {
            android.database.Cursor c = getContentResolver().query(uri, null, null, null, null);
            if (c != null) {
                int idx = c.getColumnIndex(android.provider.OpenableColumns.DISPLAY_NAME);
                if (c.moveToFirst() && idx >= 0) name = c.getString(idx);
                c.close();
            }
        } catch (Throwable ignored) {
        }
        return name == null ? "model.gguf" : name;
    }

    // ------------------------------------------------------------- 会话持久化

    private void restoreChat() {
        JSONArray arr = sessions.load(sessionId);
        if (arr.length() == 0) {
            // 极少数情况（迁移失败/手动删了 sessions）：退回老 chat.json，别让用户看到空对话
            try {
                File f = new File(getFilesDir(), "chat.json");
                File bak = new File(getFilesDir(), "chat.json.bak");
                if (!f.exists() && bak.exists()) f = bak;
                if (f.exists()) {
                    String s = Util.readText(f);
                    arr = new JSONArray(s.trim().length() == 0 ? "[]" : s);
                }
            } catch (Throwable ignored) {
            }
        }
        if (arr.length() == 0) return;
        agent.restore(arr);
        chat.restore(agent.history());
        App.append("debug_pipeline.txt", "[会话] 恢复会话 " + sessionId + "：" + arr.length() + " 条");
    }

    /** 当前会话保存到自己的文件，同时同步一份 chat.json（备份/别处兼容用）。 */
    private void saveChat() {
        try {
            File f = new File(getFilesDir(), "chat.json");
            File tmp = new File(getFilesDir(), "chat.json.tmp");
            // 坑：启动瞬间历史还没恢复完（或恢复失败）时历史是空的，一写就把真存档冲成 []，
            // 用户重启后看到「已开启新对话」。所以空历史默认不覆盖已有非空存档，
            // 只有用户主动点「新建」才允许写空（forceSaveEmpty）。
            if (agent.history().isEmpty() && !forceSaveEmpty && f.exists() && f.length() > 2) {
                return;
            }
            String json = agent.dump().toString();
            Util.writeText(tmp, json);
            // 写一半被杀会留下坏 JSON：先写临时文件再替换，旧文件另存一份备份
            if (f.exists() && f.length() > 2) {
                Util.writeText(new File(getFilesDir(), "chat.json.bak"), Util.readText(f));
            }
            if (!tmp.renameTo(f)) {
                Util.writeText(f, json);
                tmp.delete();
            }
            // 多会话：这份历史同时写进当前会话自己的文件
            sessions.save(sessionId, agent.dump());
        } catch (Throwable ignored) {
        }
    }

    // ------------------------------------------------------------- 多会话切换 / 单独删除

    private void newSession() {
        if (agent.isBusy()) {
            Toast.makeText(this, "任务进行中，先停止", Toast.LENGTH_SHORT).show();
            return;
        }
        saveChat();
        // 当前会话本来就是空的：直接复用它，别把列表堆满「新对话」
        File cur = sessions.fileFor(sessionId);
        boolean curEmpty = !cur.exists() || cur.length() <= 2 || sessions.load(sessionId).length() == 0;
        if (!curEmpty) {
            sessionId = sessions.create();
        }
        sessions.setCurrent(sessionId);
        chat.clear();
        agent.clearHistory();
        forceSaveEmpty = true;
        saveChat();
        forceSaveEmpty = false;
        chat.note("已开启新对话");
        App.append("debug_pipeline.txt", "[会话] 新建 " + sessionId);
    }

    private void showSessions() {
        if (agent.isBusy()) {
            Toast.makeText(this, "任务进行中，先停止", Toast.LENGTH_SHORT).show();
            return;
        }
        final List<SessionStore.Item> items = sessions.items();
        LinearLayout box = new LinearLayout(this);
        box.setOrientation(LinearLayout.VERTICAL);
        int p = Util.dp(this, 12);
        box.setPadding(p, Util.dp(this, 4), p, Util.dp(this, 4));

        ScrollView sv = new ScrollView(this);
        sv.addView(box);

        final AlertDialog dlg = new AlertDialog.Builder(this)
                .setTitle("历史对话（" + items.size() + "）")
                .setView(sv)
                .setNegativeButton("关闭", null)
                .create();

        if (items.isEmpty()) {
            TextView tv = new TextView(this);
            tv.setText("还没有会话。点右上角「新建」开一个。");
            tv.setTextColor(getResources().getColor(R.color.sub));
            tv.setPadding(p, p, p, p);
            box.addView(tv);
        }
        java.text.SimpleDateFormat fmt = new java.text.SimpleDateFormat("MM-dd HH:mm", java.util.Locale.CHINA);
        for (final SessionStore.Item it : items) {
            LinearLayout row = new LinearLayout(this);
            row.setOrientation(LinearLayout.HORIZONTAL);
            row.setGravity(android.view.Gravity.CENTER_VERTICAL);
            row.setPadding(Util.dp(this, 8), Util.dp(this, 10), Util.dp(this, 8), Util.dp(this, 10));
            GradientDrawable bg = new GradientDrawable();
            bg.setColor(getResources().getColor(it.id.equals(sessionId) ? R.color.cardAlt : R.color.card));
            bg.setCornerRadius(Util.dp(this, 10));
            row.setBackground(bg);
            LinearLayout.LayoutParams rlp = new LinearLayout.LayoutParams(
                    LinearLayout.LayoutParams.MATCH_PARENT, LinearLayout.LayoutParams.WRAP_CONTENT);
            rlp.bottomMargin = Util.dp(this, 8);
            row.setLayoutParams(rlp);

            LinearLayout col = new LinearLayout(this);
            col.setOrientation(LinearLayout.VERTICAL);
            TextView t1 = new TextView(this);
            t1.setText((it.id.equals(sessionId) ? "● " : "") + it.title);
            t1.setTextColor(getResources().getColor(R.color.text));
            t1.setTextSize(14f);
            TextView t2 = new TextView(this);
            t2.setText(fmt.format(new java.util.Date(it.ts)) + " · " + it.count + " 条");
            t2.setTextColor(getResources().getColor(R.color.sub));
            t2.setTextSize(11f);
            col.addView(t1);
            col.addView(t2);
            row.addView(col, new LinearLayout.LayoutParams(0,
                    LinearLayout.LayoutParams.WRAP_CONTENT, 1f));

            TextView del = new TextView(this);
            del.setText("🗑");
            del.setTextSize(17f);
            del.setPadding(Util.dp(this, 12), Util.dp(this, 6), Util.dp(this, 12), Util.dp(this, 6));
            del.setOnClickListener(new View.OnClickListener() {
                @Override
                public void onClick(View v) {
                    confirmDeleteSession(it, dlg);
                }
            });
            row.addView(del);

            row.setOnClickListener(new View.OnClickListener() {
                @Override
                public void onClick(View v) {
                    dlg.dismiss();
                    switchSession(it.id);
                }
            });
            box.addView(row);
        }
        dlg.show();
    }

    private void switchSession(String id) {
        if (id.equals(sessionId)) return;
        saveChat();
        sessionId = id;
        sessions.setCurrent(id);
        JSONArray arr = sessions.load(id);
        agent.restore(arr);
        chat.restore(agent.history());
        String title = SessionStore.titleOf(arr);
        chat.note("已切换到「" + title + "」· " + arr.length() + " 条");
        App.append("debug_pipeline.txt", "[会话] 切到 " + id + " · " + arr.length() + " 条");
    }

    private void confirmDeleteSession(final SessionStore.Item it, final AlertDialog parent) {
        new AlertDialog.Builder(this)
                .setTitle("删除这个对话？")
                .setMessage(it.title + "\n" + it.count + " 条消息。会话列表里会移除，"
                        + "同时往回收站留一份副本（最多保留 20 份，可在文件管理里找回）。")
                .setNegativeButton("取消", null)
                .setPositiveButton("删除", new android.content.DialogInterface.OnClickListener() {
                    @Override
                    public void onClick(android.content.DialogInterface d, int w) {
                        boolean cur = it.id.equals(sessionId);
                        sessions.remove(it.id);
                        if (cur) {
                            List<SessionStore.Item> rest = sessions.items();
                            if (rest.isEmpty()) {
                                sessionId = sessions.create();
                                sessions.setCurrent(sessionId);
                                agent.clearHistory();
                                chat.clear();
                            } else {
                                sessionId = rest.get(0).id;
                                sessions.setCurrent(sessionId);
                                JSONArray arr = sessions.load(sessionId);
                                agent.restore(arr);
                                chat.restore(agent.history());
                            }
                            App.append("debug_pipeline.txt", "[会话] 删除当前会话，已切到 " + sessionId);
                        }
                        forceSaveEmpty = true;
                        saveChat();
                        forceSaveEmpty = false;
                        Toast.makeText(MainActivity.this, "已删除「" + it.title + "」", Toast.LENGTH_SHORT).show();
                        if (parent != null) parent.dismiss();
                    }
                })
                .show();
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
            if (httpApi != null) httpApi.stop();
        } catch (Throwable ignored) {
        }
        try {
            if (recorder != null && recorder.isRecording()) recorder.stop();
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
