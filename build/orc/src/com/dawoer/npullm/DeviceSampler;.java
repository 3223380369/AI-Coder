package com.dawoer.npullm;
final class DeviceSampler {
    private long cpuLastIdle;
    private long cpuLastTotal;
    private float lastTempC;
    private final StringBuilder metricsBuf;
    private boolean zoneResolved;
    private java.io.File zoneTempFile;
}
