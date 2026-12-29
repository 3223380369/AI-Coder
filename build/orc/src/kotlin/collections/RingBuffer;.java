package kotlin.collections;
final class RingBuffer extends kotlin.collections.AbstractList implements java.util.RandomAccess {
    private final Object[] buffer;
    private final int capacity;
    private int size;
    private int startIndex;
}
