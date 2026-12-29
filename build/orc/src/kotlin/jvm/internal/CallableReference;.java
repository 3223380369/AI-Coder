package kotlin.jvm.internal;
public abstract class CallableReference implements kotlin.reflect.KCallable, java.io.Serializable {
    public static final Object NO_RECEIVER;
    private final boolean isTopLevel;
    private final String name;
    private final Class owner;
    protected final Object receiver;
    private transient kotlin.reflect.KCallable reflected;
    private final String signature;
}
