package com.dawoer.npullm.rag;
public final class ChatStore extends android.database.sqlite.SQLiteOpenHelper {
    private static final String DB = "chat.db";
    public static final String MAIN_CID = "main";
    private static final int VERSION = 1;
    private static volatile com.dawoer.npullm.rag.ChatStore inst;
}
