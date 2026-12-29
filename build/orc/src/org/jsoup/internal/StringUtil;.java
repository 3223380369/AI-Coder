package org.jsoup.internal;
public final class StringUtil {
    private static final int MaxCachedBuilderSize = 8192;
    private static final int MaxIdleBuilders = 8;
    private static final java.util.regex.Pattern controlChars;
    private static final java.util.regex.Pattern extraDotSegmentsPattern;
    static final String[] padding;
    private static final ThreadLocal threadLocalBuilders;
    private static final java.util.regex.Pattern validUriScheme;
}
