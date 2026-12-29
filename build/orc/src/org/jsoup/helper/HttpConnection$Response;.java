package org.jsoup.helper;
public class HttpConnection$Response extends org.jsoup.helper.HttpConnection$Base implements org.jsoup.Connection$Response {
    private static final String LOCATION = "Location";
    private static final int MAX_REDIRECTS = 20;
    private static final java.util.regex.Pattern xmlContentTypeRxp;
    private org.jsoup.internal.ControllableInputStream bodyStream;
    private java.nio.ByteBuffer byteData;
    private String charset;
    private java.net.HttpURLConnection conn;
    private final String contentType;
    private boolean executed;
    private boolean inputStreamRead;
    private int numRedirects;
    private final org.jsoup.helper.HttpConnection$Request req;
    private final int statusCode;
    private final String statusMessage;
}
