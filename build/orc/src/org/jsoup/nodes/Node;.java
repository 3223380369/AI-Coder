package org.jsoup.nodes;
public abstract class Node implements java.lang.Cloneable {
    static final java.util.List EmptyNodes = None;
    static final String EmptyString = "";
    org.jsoup.nodes.Node parentNode;
    int siblingIndex;
}
