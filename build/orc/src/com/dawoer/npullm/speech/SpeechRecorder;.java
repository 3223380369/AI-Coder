package com.dawoer.npullm.speech;
public final class SpeechRecorder {
    private static final java.io.ByteArrayOutputStream BUF = None;
    private static final int BUF_BYTES = 1920000;
    private static final int MAX_MS = 60000;
    public static final int RATE = 16000;
    private static android.media.AudioRecord ar;
    private static volatile int level;
    private static volatile boolean recording;
    private static long startedAt;
    private static Thread worker;
}
