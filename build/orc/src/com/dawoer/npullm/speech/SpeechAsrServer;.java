package com.dawoer.npullm.speech;
public class SpeechAsrServer extends fi.iki.elonen.NanoHTTPD {
    public static final String PROTO_VERSION = "vc176-asr1";
    private volatile String apiKey;
    private final android.content.Context ctx;
}
