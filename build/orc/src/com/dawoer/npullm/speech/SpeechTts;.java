package com.dawoer.npullm.speech;
public final class SpeechTts {
    private static final Object LOCK = None;
    private static long lastUsedMs = 0;
    private static String loadedPath = "";
    private static int sampleRate;
    private static int speakers;
    private static com.k2fsa.sherpa.onnx.OfflineTts tts;
}
