package kotlin.collections.builders;
public final class ListBuilder extends kotlin.collections.AbstractMutableList implements java.util.List, java.util.RandomAccess, java.io.Serializable, kotlin.jvm.internal.markers.KMutableList {
    private static final kotlin.collections.builders.ListBuilder$Companion Companion;
    private static final kotlin.collections.builders.ListBuilder Empty;
    private Object[] array;
    private final kotlin.collections.builders.ListBuilder backing;
    private boolean isReadOnly;
    private int length;
    private int offset;
    private final kotlin.collections.builders.ListBuilder root;
}
