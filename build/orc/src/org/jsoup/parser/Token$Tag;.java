package org.jsoup.parser;
abstract class Token$Tag extends org.jsoup.parser.Token {
    static final synthetic boolean $assertionsDisabled = False;
    private static final int MaxAttributes = 512;
    private String attrName;
    int attrNameEnd;
    private final StringBuilder attrNameSb;
    int attrNameStart;
    int attrValEnd;
    int attrValStart;
    private String attrValue;
    private final StringBuilder attrValueSb;
    org.jsoup.nodes.Attributes attributes;
    private boolean hasAttrName;
    private boolean hasAttrValue;
    private boolean hasEmptyAttrValue;
    protected String normalName;
    boolean selfClosing;
    protected String tagName;
    final boolean trackSource;
    final org.jsoup.parser.TreeBuilder treeBuilder;
}
