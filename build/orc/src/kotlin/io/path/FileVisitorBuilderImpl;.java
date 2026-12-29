package kotlin.io.path;
public final class FileVisitorBuilderImpl implements kotlin.io.path.FileVisitorBuilder {
    private boolean isBuilt;
    private kotlin.jvm.functions.Function2 onPostVisitDirectory;
    private kotlin.jvm.functions.Function2 onPreVisitDirectory;
    private kotlin.jvm.functions.Function2 onVisitFile;
    private kotlin.jvm.functions.Function2 onVisitFileFailed;
}
