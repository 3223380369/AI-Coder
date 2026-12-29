package kotlin.jvm.internal;
public final class TypeReference implements kotlin.reflect.KType {
    public static final kotlin.jvm.internal.TypeReference$Companion Companion = None;
    public static final int IS_MARKED_NULLABLE = 1;
    public static final int IS_MUTABLE_COLLECTION_TYPE = 2;
    public static final int IS_NOTHING_TYPE = 4;
    private final java.util.List arguments;
    private final kotlin.reflect.KClassifier classifier;
    private final int flags;
    private final kotlin.reflect.KType platformTypeUpperBound;
}
