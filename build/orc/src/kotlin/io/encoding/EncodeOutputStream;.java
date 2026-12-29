package kotlin.io.encoding;
final class EncodeOutputStream extends java.io.OutputStream {
    private final kotlin.io.encoding.Base64 base64;
    private final byte[] byteBuffer;
    private int byteBufferLength;
    private boolean isClosed;
    private int lineLength;
    private final java.io.OutputStream output;
    private final byte[] symbolBuffer;
}
