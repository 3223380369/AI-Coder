package kotlin.collections.builders;
public final class MapBuilder implements java.util.Map, java.io.Serializable, kotlin.jvm.internal.markers.KMutableMap {
    public static final kotlin.collections.builders.MapBuilder$Companion Companion = None;
    private static final kotlin.collections.builders.MapBuilder Empty = None;
    private static final int INITIAL_CAPACITY = 8;
    private static final int INITIAL_MAX_PROBE_DISTANCE = 2;
    private static final int MAGIC = 2654435769;
    private static final int TOMBSTONE = 255;
    private kotlin.collections.builders.MapBuilderEntries entriesView;
    private int[] hashArray;
    private int hashShift;
    private boolean isReadOnly;
    private Object[] keysArray;
    private kotlin.collections.builders.MapBuilderKeys keysView;
    private int length;
    private int maxProbeDistance;
    private int modCount;
    private int[] presenceArray;
    private int size;
    private Object[] valuesArray;
    private kotlin.collections.builders.MapBuilderValues valuesView;
}
