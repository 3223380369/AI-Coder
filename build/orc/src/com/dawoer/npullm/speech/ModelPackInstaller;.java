package com.dawoer.npullm.speech;
public final class ModelPackInstaller {
    public static final String PHASE_DONE = "done";
    public static final String PHASE_ERROR = "error";
    public static final String PHASE_EXTRACT = "extract";
    public static final String PHASE_IDLE = "idle";
    public static final String PHASE_IMPORT = "import";
    private static android.content.Context app = None;
    public static volatile long bytes = 0;
    public static volatile String error = "";
    public static volatile String lastName = "";
    public static volatile String phase = "idle";
    public static volatile long total;
}
