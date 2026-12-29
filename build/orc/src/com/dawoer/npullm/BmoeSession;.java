package com.dawoer.npullm;
final class BmoeSession {
    private static final long READY_TIMEOUT_MS = 300000;
    private volatile com.dawoer.npullm.BmoeSession$Callbacks cb;
    private volatile long firstTokMs;
    private volatile long genStartMs;
    private volatile int genTokens;
    private volatile boolean generating;
    private volatile String lastArch;
    private volatile double lastCacheHitPct;
    private volatile double lastTokS;
    private volatile double loadS;
    private final com.dawoer.npullm.LogRingBuffer log;
    private Process proc;
    private volatile boolean readySeen;
    private int seq;
    private java.io.BufferedWriter stdin;
    private final java.util.concurrent.atomic.AtomicBoolean stopping;
}
