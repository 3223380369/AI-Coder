package fi.iki.elonen;
public abstract class NanoHTTPD {
    private static final java.util.regex.Pattern CONTENT_DISPOSITION_ATTRIBUTE_PATTERN = None;
    private static final String CONTENT_DISPOSITION_ATTRIBUTE_REGEX = "[ |\t]*([a-zA-Z]*)[ |\t]*=[ |\t]*['|"]([^"^']*)['|"]";
    private static final java.util.regex.Pattern CONTENT_DISPOSITION_PATTERN = None;
    private static final String CONTENT_DISPOSITION_REGEX = "([ |\t]*Content-Disposition[ |\t]*:)(.*)";
    private static final java.util.regex.Pattern CONTENT_TYPE_PATTERN = None;
    private static final String CONTENT_TYPE_REGEX = "([ |\t]*content-type[ |\t]*:)(.*)";
    private static final java.util.logging.Logger LOG = None;
    public static final String MIME_HTML = "text/html";
    public static final String MIME_PLAINTEXT = "text/plain";
    protected static java.util.Map MIME_TYPES = None;
    private static final String QUERY_STRING_PARAMETER = "NanoHttpd.QUERY_STRING";
    public static final int SOCKET_READ_TIMEOUT = 5000;
    protected fi.iki.elonen.NanoHTTPD$AsyncRunner asyncRunner;
    private final String hostname;
    private final int myPort;
    private volatile java.net.ServerSocket myServerSocket;
    private Thread myThread;
    private fi.iki.elonen.NanoHTTPD$ServerSocketFactory serverSocketFactory;
    private fi.iki.elonen.NanoHTTPD$TempFileManagerFactory tempFileManagerFactory;
}
