package kotlin;
final class SynchronizedLazyImpl implements kotlin.Lazy, java.io.Serializable {
    private volatile Object _value;
    private kotlin.jvm.functions.Function0 initializer;
    private final Object lock;
}
