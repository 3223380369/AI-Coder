package com.dawoer.npullm.search;
public class SearchService {
    public static final int BLOCK_MAX_CHARS = 4000;
    static final String BROWSER_UA = "Mozilla/5.0 (Linux; Android 14) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0.0.0 Mobile Safari/537.36";
    public static final int CONNECT_TIMEOUT_MS = 8000;
    public static final int COUNT_DEFAULT = 5;
    public static final int COUNT_MAX = 20;
    public static final int COUNT_MIN = 1;
    public static final int MERGE_MAX = 8;
    public static final int READ_TIMEOUT_MS = 8000;
    static final int RETRY_BING_CAP = 128;
    static final java.util.List RETRY_BING_QUERIES;
    private final com.dawoer.npullm.search.SearchService$CircuitBreakerTracker breaker;
}
