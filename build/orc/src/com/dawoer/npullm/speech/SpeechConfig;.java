package com.dawoer.npullm.speech;
public final class SpeechConfig {
    public static final int DEF_PORT_ASR = 8085;
    public static final int DEF_PORT_TTS = 8084;
    public static final String KIND_ASR = "asr";
    public static final String KIND_TTS = "tts";
    private static final String PREFS = "npullm_speech";
    private static final int[] TAKEN_PORTS;
    private static android.content.Context app;
}
