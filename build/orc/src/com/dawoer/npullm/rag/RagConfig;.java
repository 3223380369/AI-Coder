package com.dawoer.npullm.rag;
public final class RagConfig {
    public static final String CHAT_LIB_NAME = "\u804a\u5929\u8bb0\u5fc6";
    public static final String CHAT_LIB_URI = "internal:chat";
    public static final int DEFAULT_PORT = 8082;
    public static final int DEFAULT_TOPK = 5;
    public static final int EMBED_PORT = 8083;
    private static final String PREFS = "npullm_rag";
    private static android.content.Context app;
    private static volatile android.content.SharedPreferences sp;
}
