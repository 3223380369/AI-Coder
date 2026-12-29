package org.jsoup.nodes;
public class NodeIterator implements java.util.Iterator {
    private org.jsoup.nodes.Node current;
    private org.jsoup.nodes.Node currentParent;
    private org.jsoup.nodes.Node next;
    private org.jsoup.nodes.Node previous;
    private org.jsoup.nodes.Node root;
    private final Class type;
}
