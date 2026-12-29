package com.dawoer.npullm.speech;
public class SpeechForegroundService extends android.app.Service {
    static final String ACTION_STOP = "com.dawoer.npullm.STOP_SPEECH_SERVER";
    static final String CHANNEL_ID = "speech_tts_v1";
    static final int NOTIF_ID = 45;
    private static final long TICK_MS = 60000;
    public static volatile boolean alive;
    private final android.os.Handler main;
    private com.dawoer.npullm.speech.SpeechServer server;
}
