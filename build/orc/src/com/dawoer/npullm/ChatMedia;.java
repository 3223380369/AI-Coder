package com.dawoer.npullm;
final class ChatMedia {
    private static final int REC_RATE = 16000;
    static final String REF_PREFIX = "media_ref://chatmedia/";
    private static android.media.AudioRecord recAudio;
    private static java.io.ByteArrayOutputStream recPcm;
    private static volatile boolean recRunning;
    private static Thread recThread;
    static volatile boolean recordPendingPermission;
    private static final Object recorderLock;
}
