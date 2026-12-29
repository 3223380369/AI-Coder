package com.dawoer.npullm;
public class MainActivity extends android.app.Activity {
    static final int REQ_CHAT_CAMERA = 3101;
    static final int REQ_CHAT_MEDIA = 3102;
    static final int REQ_CHAT_RECORD = 3103;
    static final int REQ_RAG_DIR = 3104;
    static final int REQ_SPEECH_DIR = 3106;
    static final int REQ_SPEECH_MIC = 3107;
    static final int REQ_SPEECH_PKG = 3105;
    static final String[] SEED_IDS = None;
    private static ref.WeakReference instanceRef = None;
    static volatile String speechPickKind = "tts";
    private boolean backCallbackRegistered;
    private boolean batteryAsked;
    private com.dawoer.npullm.MainActivity$Bridge bridge;
    private final com.dawoer.npullm.ServerChatStreamer chat;
    private android.net.Uri chatCameraOut;
    private volatile String chatHistMirror;
    private String chatPickKind;
    private String chatPickMime;
    private String pendingMenuSlotSave;
    private String pendingSlotAttach;
    private android.content.SharedPreferences prefs;
    private com.dawoer.npullm.LlamaServerManager server;
    private android.webkit.WebView web;
}
