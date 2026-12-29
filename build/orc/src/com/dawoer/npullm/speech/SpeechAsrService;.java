package com.dawoer.npullm.speech;
public class SpeechAsrService extends android.app.Service {
    static final String ACTION_STOP = "com.dawoer.npullm.STOP_SPEECH_ASR";
    static final String CHANNEL_ID = "speech_asr_v1";
    static final int NOTIF_ID = 46;
    private static final long TICK_MS = 60000;
    public static volatile boolean alive;
    private final android.os.Handler main;
    private com.dawoer.npullm.speech.SpeechAsrServer server;
}
