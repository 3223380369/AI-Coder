package com.dawoer.npullm;
final class BmoeModelManager {
    private static final java.util.regex.Pattern GGUF;
    private static final java.util.regex.Pattern SHARD;
    private static volatile com.dawoer.npullm.BmoeModelManager sInstance;
    private volatile boolean busy;
    private volatile long bytes;
    private volatile int count;
    private final android.content.Context ctx;
    private volatile String error;
    private volatile int idx;
    private volatile String name;
    private volatile com.dawoer.npullm.BmoeModelManager$Notifier notifier;
    private volatile String phase;
    private volatile long total;
}
