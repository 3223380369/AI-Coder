package com.dawoer.npullm.speech;
public final class SpeechAsr {
    public static final String FAMILY = "sensevoice";
    private static final Object LOCK = None;
    private static long lastUsedMs = 0;
    private static String loadedPath = "";
    private static com.k2fsa.sherpa.onnx.OfflineRecognizer rec;
}
