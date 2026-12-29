package org.jsoup.internal;
public final class ConstrainableInputStream extends java.io.BufferedInputStream {
    private final boolean capped;
    private boolean interrupted;
    private final int maxSize;
    private int remaining;
    private long startTime;
    private long timeout;
}
