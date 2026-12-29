package kotlin;
final class SafePublicationLazyImpl implements kotlin.Lazy, java.io.Serializable {
    public static final kotlin.SafePublicationLazyImpl$Companion Companion;
    private static final java.util.concurrent.atomic.AtomicReferenceFieldUpdater valueUpdater;
    private volatile Object _value;
    private final Object final;
    private volatile kotlin.jvm.functions.Function0 initializer;
}
