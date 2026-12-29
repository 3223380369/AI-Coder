package com.dawoer.npullm.rag;
public class RagForegroundService extends android.app.Service {
    static final String ACTION_STOP = "com.dawoer.npullm.STOP_RAG_SERVER";
    static final String CHANNEL_ID = "rag_server_v1";
    static final int NOTIF_ID = 44;
    private static final long TICK_MS = 60000;
    public static volatile boolean alive;
    private final android.os.Handler main;
    private com.dawoer.npullm.rag.RagServer server;
    private com.dawoer.npullm.rag.RagService svc;
}
