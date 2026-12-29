package kotlin.io;
public final class FileTreeWalk implements kotlin.sequences.Sequence {
    private final kotlin.io.FileWalkDirection direction;
    private final int maxDepth;
    private final kotlin.jvm.functions.Function1 onEnter;
    private final kotlin.jvm.functions.Function2 onFail;
    private final kotlin.jvm.functions.Function1 onLeave;
    private final java.io.File start;
}
