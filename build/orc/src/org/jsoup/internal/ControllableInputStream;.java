package org.jsoup.internal;
public class ControllableInputStream extends java.io.FilterInputStream {
    private final java.io.BufferedInputStream buff;
    private final boolean capped;
    private boolean interrupted;
    private int markPos;
    private final int maxSize;
    private int remaining;
    private long startTime;
    private long timeout;
}
