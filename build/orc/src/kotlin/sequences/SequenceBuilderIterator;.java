package kotlin.sequences;
final class SequenceBuilderIterator extends kotlin.sequences.SequenceScope implements java.util.Iterator, kotlin.coroutines.Continuation, kotlin.jvm.internal.markers.KMappedMarker {
    private java.util.Iterator nextIterator;
    private kotlin.coroutines.Continuation nextStep;
    private Object nextValue;
    private int state;
}
