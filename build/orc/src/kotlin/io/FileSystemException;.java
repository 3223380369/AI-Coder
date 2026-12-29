package kotlin.io;
public class FileSystemException extends java.io.IOException {
    private final java.io.File file;
    private final java.io.File other;
    private final String reason;
}
