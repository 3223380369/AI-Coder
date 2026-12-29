package com.dawoer.npullm.search;
public class SearchForegroundService extends android.app.Service {
    static final String ACTION_STOP = "com.dawoer.npullm.STOP_SEARCH_SERVER";
    static final String CHANNEL_ID = "search_server_v1";
    static final int NOTIF_ID = 43;
    private final android.os.Handler main;
    private com.dawoer.npullm.search.SearchServer server;
}
