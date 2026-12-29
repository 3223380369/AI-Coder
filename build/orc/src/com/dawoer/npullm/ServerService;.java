package com.dawoer.npullm;
public class ServerService extends android.app.Service {
    static final String ACTION_REBORN = "com.dawoer.npullm.REBORN_SERVER";
    static final String ACTION_STOP = "com.dawoer.npullm.STOP_SERVER";
    static final String CHANNEL_ID = "llama_server_v2";
    static final String[] MEM_SCAN_NAMES = None;
    static final int NOTIF_ID = 42;
    static final int REBORN_ADOPTED = 1;
    static final String[] REBORN_KEYS = None;
    static final String REBORN_MS = "rebornMs";
    static final int REBORN_NONE = 3;
    static final String REBORN_PREFS = "reborn";
    static final int REBORN_RELAUNCHED = 2;
    static final int ST_ERROR_MIRROR = 3;
    static final int ST_READY_MIRROR = 0;
    static final long WATCHDOG_MS = 30000;
    private String lastBody;
    private long lastNonEmptyMs;
    private long lastRssBytes;
    private final android.os.Handler main;
    private boolean memAlarmOn;
    private final com.dawoer.npullm.DeviceSampler sampler;
    private boolean tickerOn;
    private android.os.PowerManager$WakeLock wakeLock;
    private android.net.wifi.WifiManager$WifiLock wifiLock;
}
