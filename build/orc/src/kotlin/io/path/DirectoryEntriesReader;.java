package kotlin.io.path;
final class DirectoryEntriesReader extends java.nio.file.SimpleFileVisitor {
    private kotlin.io.path.PathNode directoryNode;
    private kotlin.collections.ArrayDeque entries;
    private final boolean followLinks;
}
