package org.jsoup.parser;
public class Parser {
    public static final String NamespaceHtml = "http://www.w3.org/1999/xhtml";
    public static final String NamespaceMathml = "http://www.w3.org/1998/Math/MathML";
    public static final String NamespaceSvg = "http://www.w3.org/2000/svg";
    public static final String NamespaceXml = "http://www.w3.org/XML/1998/namespace";
    private org.jsoup.parser.ParseErrorList errors;
    private org.jsoup.parser.ParseSettings settings;
    private boolean trackPosition;
    private org.jsoup.parser.TreeBuilder treeBuilder;
}
