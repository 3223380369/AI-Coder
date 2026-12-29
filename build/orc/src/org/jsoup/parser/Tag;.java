package org.jsoup.parser;
public class Tag implements java.lang.Cloneable {
    private static final java.util.Map Tags;
    private static final String[] blockTags;
    private static final String[] emptyTags;
    private static final String[] formListedTags;
    private static final String[] formSubmitTags;
    private static final String[] formatAsInlineTags;
    private static final String[] inlineTags;
    private static final java.util.Map namespaces;
    private static final String[] preserveWhitespaceTags;
    private boolean empty;
    private boolean formList;
    private boolean formSubmit;
    private boolean formatAsBlock;
    private boolean isBlock;
    private String namespace;
    private final String normalName;
    private boolean preserveWhitespace;
    private boolean selfClosing;
    private String tagName;
}
