package com.dawoer.npullm.rag;
final class RagStore extends android.database.sqlite.SQLiteOpenHelper {
    private static final String DB = "rag.db";
    private static final int VERSION = 1;
    private volatile com.dawoer.npullm.rag.RagStore$Cache cache;
}
