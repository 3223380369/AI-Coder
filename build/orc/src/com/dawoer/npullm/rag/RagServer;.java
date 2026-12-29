package com.dawoer.npullm.rag;
public class RagServer extends fi.iki.elonen.NanoHTTPD {
    public static final String PROTO_VERSION = "vc159-rag1";
    private volatile String apiKey;
    private volatile com.dawoer.npullm.rag.RagService svc;
}
