package fi.iki.elonen;
public class NanoHTTPD$ContentType {
    private static final String ASCII_ENCODING = "US-ASCII";
    private static final java.util.regex.Pattern BOUNDARY_PATTERN = None;
    private static final String BOUNDARY_REGEX = "[ |\t]*(boundary)[ |\t]*=[ |\t]*['|"]?([^"^'^;^,]*)['|"]?";
    private static final java.util.regex.Pattern CHARSET_PATTERN = None;
    private static final String CHARSET_REGEX = "[ |\t]*(charset)[ |\t]*=[ |\t]*['|"]?([^"^'^;^,]*)['|"]?";
    private static final String CONTENT_REGEX = "[ |\t]*([^/^ ^;^,]+/[^ ^;^,]+)";
    private static final java.util.regex.Pattern MIME_PATTERN = None;
    private static final String MULTIPART_FORM_DATA_HEADER = "multipart/form-data";
    private final String boundary;
    private final String contentType;
    private final String contentTypeHeader;
    private final String encoding;
}
