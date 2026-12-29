package kotlin.collections.builders;
public final class SerializedCollection implements java.io.Externalizable {
    public static final kotlin.collections.builders.SerializedCollection$Companion Companion = None;
    private static final long serialVersionUID = 0;
    public static final int tagList = 0;
    public static final int tagSet = 1;
    private java.util.Collection collection;
    private final int tag;
}
