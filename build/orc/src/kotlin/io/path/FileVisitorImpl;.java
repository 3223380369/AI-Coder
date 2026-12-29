package kotlin.io.path;
final class FileVisitorImpl extends java.nio.file.SimpleFileVisitor {
    private final kotlin.jvm.functions.Function2 onPostVisitDirectory;
    private final kotlin.jvm.functions.Function2 onPreVisitDirectory;
    private final kotlin.jvm.functions.Function2 onVisitFile;
    private final kotlin.jvm.functions.Function2 onVisitFileFailed;
}
