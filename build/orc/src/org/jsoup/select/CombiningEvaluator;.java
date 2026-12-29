package org.jsoup.select;
public abstract class CombiningEvaluator extends org.jsoup.select.Evaluator {
    private static final java.util.Comparator costComparator;
    int cost;
    final java.util.ArrayList evaluators;
    int num;
    final java.util.ArrayList sortedEvaluators;
}
