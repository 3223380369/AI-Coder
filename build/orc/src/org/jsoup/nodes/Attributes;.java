package org.jsoup.nodes;
public class Attributes implements java.lang.Iterable, java.lang.Cloneable {
    private static final String EmptyString = "";
    private static final int GrowthFactor = 2;
    private static final int InitialCapacity = 3;
    static final char InternalPrefix = 47;
    static final int NotFound = 255;
    protected static final String dataPrefix = "data-";
    String[] keys;
    private int size;
    Object[] vals;
}
