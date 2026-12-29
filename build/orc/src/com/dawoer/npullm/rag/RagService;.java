package com.dawoer.npullm.rag;
public final class RagService {
    private static volatile com.dawoer.npullm.rag.RagService inst;
    private final android.content.Context ctx;
    private final com.dawoer.npullm.rag.RagEmbedClient embed;
    private final com.dawoer.npullm.rag.RagIndexer indexer;
    private volatile long lastEmbedCall;
    private final com.dawoer.npullm.rag.RagStore store;
}
