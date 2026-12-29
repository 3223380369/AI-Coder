package fi.iki.elonen;
public class NanoHTTPD$HTTPSession implements fi.iki.elonen.NanoHTTPD$IHTTPSession {
    public static final int BUFSIZE = 8192;
    public static final int MAX_HEADER_SIZE = 1024;
    private static final int MEMORY_STORE_LIMIT = 1024;
    private static final int REQUEST_BUFFER_LEN = 512;
    private fi.iki.elonen.NanoHTTPD$CookieHandler cookies;
    private java.util.Map headers;
    private final java.io.BufferedInputStream inputStream;
    private fi.iki.elonen.NanoHTTPD$Method method;
    private final java.io.OutputStream outputStream;
    private java.util.Map parms;
    private String protocolVersion;
    private String queryParameterString;
    private String remoteHostname;
    private String remoteIp;
    private int rlen;
    private int splitbyte;
    private final fi.iki.elonen.NanoHTTPD$TempFileManager tempFileManager;
    final synthetic fi.iki.elonen.NanoHTTPD this$0;
    private String uri;
}
