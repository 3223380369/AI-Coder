package org.jsoup.parser;
abstract class Token {
    static final int Unset = 255;
    private int endPos;
    private int startPos;
    final org.jsoup.parser.Token$TokenType type;
}
