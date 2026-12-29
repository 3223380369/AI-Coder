package com.dawoer.npullm.search;
public final class SearchController {
    public static final String STATE_ERROR = "error";
    public static final String STATE_OFF = "off";
    public static final String STATE_ON = "on";
    public static final String STATE_STARTING = "starting";
    private static volatile String lastError = "";
    private static volatile long sinceMs = 0;
    private static volatile String state = "off";
}
