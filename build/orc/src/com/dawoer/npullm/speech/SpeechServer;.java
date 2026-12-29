package com.dawoer.npullm.speech;
public class SpeechServer extends fi.iki.elonen.NanoHTTPD {
    private static final int MAX_TEXT = 1000;
    public static final String PROTO_VERSION = "vc166-tts1";
    private volatile String apiKey;
    private final android.content.Context ctx;
}
