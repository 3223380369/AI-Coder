package org.jsoup.parser;
final class Tokeniser {
    static final synthetic boolean $assertionsDisabled = False;
    private static final int Unset = 255;
    private static final char[] notCharRefCharsSorted = None;
    static final char replacementChar = 65533;
    static final int[] win1252Extensions = None;
    static final int win1252ExtensionsStart = 128;
    final org.jsoup.parser.Token$Character charPending;
    private int charStartPos;
    private final StringBuilder charsBuilder;
    private String charsString;
    private final int[] codepointHolder;
    final org.jsoup.parser.Token$Comment commentPending;
    final StringBuilder dataBuffer;
    final org.jsoup.parser.Token$Doctype doctypePending;
    private org.jsoup.parser.Token emitPending;
    final org.jsoup.parser.Token$EndTag endPending;
    private final org.jsoup.parser.ParseErrorList errors;
    private boolean isEmitPending;
    private String lastStartCloseSeq;
    private String lastStartTag;
    private int markupStartPos;
    private final int[] multipointHolder;
    private final org.jsoup.parser.CharacterReader reader;
    final org.jsoup.parser.Token$StartTag startPending;
    private org.jsoup.parser.TokeniserState state;
    org.jsoup.parser.Token$Tag tagPending;
}
