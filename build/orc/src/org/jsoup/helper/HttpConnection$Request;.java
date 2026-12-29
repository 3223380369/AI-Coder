package org.jsoup.helper;
public class HttpConnection$Request extends org.jsoup.helper.HttpConnection$Base implements org.jsoup.Connection$Request {
    private org.jsoup.helper.RequestAuthenticator authenticator;
    private String body;
    private java.net.CookieManager cookieManager;
    private final java.util.Collection data;
    private volatile boolean executing;
    private boolean followRedirects;
    private boolean ignoreContentType;
    private boolean ignoreHttpErrors;
    private int maxBodySizeBytes;
    private org.jsoup.parser.Parser parser;
    private boolean parserDefined;
    private String postDataCharset;
    private java.net.Proxy proxy;
    private javax.net.ssl.SSLSocketFactory sslSocketFactory;
    private int timeoutMilliseconds;
}
