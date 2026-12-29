package com.dawoer.npullm.rag;
final class RagEmbedClient {
    private static final long BOOT_WAIT_MS = 90000;
    private static final int CONNECT_MS = 4000;
    private static final long IDLE_RECYCLE_MS = 300000;
    static final String MODEL_ASSET = "rag/bge-small-zh-v1.5-q8_0.gguf";
    static final String MODEL_NAME = "bge-small-zh-v1.5-q8_0.gguf";
    private static final int READ_MS = 120000;
    private final android.content.Context ctx;
    private final java.util.List drains;
    private volatile long lastUsed;
    private Process proc;
    private volatile boolean starting;
}
