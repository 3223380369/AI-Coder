package kotlin.sequences;
public final class FilteringSequence implements kotlin.sequences.Sequence {
    private final kotlin.jvm.functions.Function1 predicate;
    private final boolean sendWhen;
    private final kotlin.sequences.Sequence sequence;
}
