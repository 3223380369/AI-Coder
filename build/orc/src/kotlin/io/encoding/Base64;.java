package kotlin.io.encoding;
public class Base64 {
    public static final kotlin.io.encoding.Base64$Default Default = None;
    private static final kotlin.io.encoding.Base64 Mime = None;
    private static final kotlin.io.encoding.Base64 UrlSafe = None;
    private static final int bitsPerByte = 8;
    private static final int bitsPerSymbol = 6;
    public static final int bytesPerGroup = 3;
    private static final int mimeGroupsPerLine = 19;
    public static final int mimeLineLength = 76;
    private static final byte[] mimeLineSeparatorSymbols = None;
    public static final byte padSymbol = 0x3d;
    public static final int symbolsPerGroup = 4;
    private final boolean isMimeScheme;
    private final boolean isUrlSafe;
}
