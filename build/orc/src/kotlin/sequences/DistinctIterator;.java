package kotlin.sequences;
final class DistinctIterator extends kotlin.collections.AbstractIterator {
    private final kotlin.jvm.functions.Function1 keySelector;
    private final java.util.HashSet observed;
    private final java.util.Iterator source;
}
