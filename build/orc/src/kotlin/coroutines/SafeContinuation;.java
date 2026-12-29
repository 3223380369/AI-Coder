package kotlin.coroutines;
public final class SafeContinuation implements kotlin.coroutines.Continuation, kotlin.coroutines.jvm.internal.CoroutineStackFrame {
    private static final kotlin.coroutines.SafeContinuation$Companion Companion;
    private static final java.util.concurrent.atomic.AtomicReferenceFieldUpdater RESULT;
    private final kotlin.coroutines.Continuation delegate;
    private volatile Object result;
}
