package org.jsoup.select;
abstract class StructuralEvaluator extends org.jsoup.select.Evaluator {
    final org.jsoup.select.Evaluator evaluator;
    final ThreadLocal threadMemo;
}
