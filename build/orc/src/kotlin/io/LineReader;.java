package kotlin.io;
public final class LineReader {
    private static final int BUFFER_SIZE = 32;
    public static final kotlin.io.LineReader INSTANCE;
    private static final java.nio.ByteBuffer byteBuf;
    private static final byte[] bytes;
    private static final java.nio.CharBuffer charBuf;
    private static final char[] chars;
    private static java.nio.charset.CharsetDecoder decoder;
    private static boolean directEOL;
    private static final StringBuilder sb;
}
