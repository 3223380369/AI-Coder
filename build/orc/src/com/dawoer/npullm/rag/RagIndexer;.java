package com.dawoer.npullm.rag;
public final class RagIndexer {
    private static final String[] EXT = None;
    static final int MAX_FILES = 5000;
    static final long MAX_FILE_BYTES = 2097152;
    private static final String[] PROJ;
    static volatile String currentFile;
    static volatile int done;
    static volatile String phase;
    static volatile int total;
    private final android.content.Context ctx;
    private final com.dawoer.npullm.rag.RagEmbedClient embed;
    private final com.dawoer.npullm.rag.RagStore store;
}
