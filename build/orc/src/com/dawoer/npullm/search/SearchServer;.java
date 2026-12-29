package com.dawoer.npullm.search;
public class SearchServer extends fi.iki.elonen.NanoHTTPD {
    public static final int PORT = 8081;
    public static final String PROTO_VERSION = "vc160-ws1";
    private volatile String apiKey;
    private volatile com.dawoer.npullm.search.SearchService service;
}
