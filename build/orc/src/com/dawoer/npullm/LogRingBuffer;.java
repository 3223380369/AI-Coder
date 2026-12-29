package com.dawoer.npullm;
final class LogRingBuffer {
    private long dropped;
    private final java.util.Deque lines;
    private final int maxLines;
    private String pending;
    private boolean pendingValid;
}
