package org.jsoup.parser;
abstract class TreeBuilder {
    String baseUri;
    org.jsoup.parser.Token currentToken;
    org.jsoup.nodes.Document doc;
    private final org.jsoup.parser.Token$EndTag end;
    protected org.jsoup.parser.Parser parser;
    org.jsoup.parser.CharacterReader reader;
    java.util.Map seenTags;
    org.jsoup.parser.ParseSettings settings;
    java.util.ArrayList stack;
    private org.jsoup.parser.Token$StartTag start;
    org.jsoup.parser.Tokeniser tokeniser;
    boolean trackSourceRange;
}
