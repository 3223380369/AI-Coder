package fi.iki.elonen;
public class NanoHTTPD$Response implements java.io.Closeable {
    private boolean chunkedTransfer;
    private long contentLength;
    private java.io.InputStream data;
    private boolean encodeAsGzip;
    private final java.util.Map header;
    private boolean keepAlive;
    private final java.util.Map lowerCaseHeader;
    private String mimeType;
    private fi.iki.elonen.NanoHTTPD$Method requestMethod;
    private fi.iki.elonen.NanoHTTPD$Response$IStatus status;
}
