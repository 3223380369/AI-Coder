package com.dawoer.npullm;
final class BmoeServiceManager {
    private static final String CLI_ARGS_FIXED = "--moe-stream --dense-weights anon --cache-mb 3072 --overlap";
    static final String ENV_STALL_WALL = "900";
    static final String ENV_TOTAL_WALL = "1800";
    private static final long READY_TIMEOUT_MS = 600000;
    private volatile int cliPid;
    private Thread healthThread;
    private Process proc;
    private volatile boolean running;
}
