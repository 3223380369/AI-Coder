package org.jsoup.helper;
public class W3CDom$W3CBuilder implements org.jsoup.select.NodeVisitor {
    private static final String xmlnsKey = "xmlns";
    private static final String xmlnsPrefix = "xmlns:";
    private final org.jsoup.nodes.Element contextElement;
    private org.w3c.dom.Node dest;
    private final org.w3c.dom.Document doc;
    private boolean namespaceAware;
    private final java.util.Stack namespacesStack;
    private org.jsoup.nodes.Document$OutputSettings$Syntax syntax;
}
