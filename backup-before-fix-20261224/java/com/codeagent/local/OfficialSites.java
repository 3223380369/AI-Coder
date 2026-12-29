package com.codeagent.local;

import java.util.ArrayList;
import java.util.List;
import java.util.Locale;

/**
 * 官方「目录页」直链表：这是一张数据表，不是逻辑硬编码。
 *
 * 为什么需要它：搜索引擎回的往往是入口页/介绍页，真正写着发布日期的那一页（downloads / releases 目录）
 * 反而排不上去。这些目录页结构稳定、URL 几乎不变，直接抓一页比换五条检索式都准。
 * 需要支持新东西时，往表里加一行即可，不用改任何流程代码。
 */
public final class OfficialSites {

    /** {匹配词, 目录页 URL, 说明}。匹配词只做小写包含判断。 */
    private static final String[][] TABLE = {
            {"python", "https://www.python.org/downloads/", "Python 官方下载目录（每个版本带发行日期）"},
            {"node", "https://nodejs.org/en/download/current", "Node.js 当前版本目录"},
            {"nodejs", "https://nodejs.org/en/download/current", "Node.js 当前版本目录"},
            {"django", "https://www.djangoproject.com/download/", "Django 官方下载页（含各版本日期）"},
            {"flask", "https://pypi.org/project/Flask/#history", "Flask 各版本发布时间"},
            {"pandas", "https://pypi.org/project/pandas/#history", "pandas 各版本发布时间"},
            {"numpy", "https://pypi.org/project/numpy/#history", "numpy 各版本发布时间"},
            {"go", "https://go.dev/dl/", "Go 官方下载目录"},
            {"golang", "https://go.dev/dl/", "Go 官方下载目录"},
            {"rust", "https://www.rust-lang.org/tools/install", "Rust 安装与版本页"},
            {"java", "https://adoptium.net/temurin/releases/", "Temurin JDK 发布目录"},
            {"jdk", "https://adoptium.net/temurin/releases/", "Temurin JDK 发布目录"},
            {"gradle", "https://developer.android.com/build/releases/gradle-plugin", "AGP/Gradle 版本对应表"},
            {"android", "https://developer.android.com/build/releases/gradle-plugin", "AGP/Gradle 版本对应表"},
            {"llama.cpp", "https://github.com/ggml-org/llama.cpp/releases", "llama.cpp Release 列表"},
            {"llama", "https://github.com/ggml-org/llama.cpp/releases", "llama.cpp Release 列表"},
            {"termux", "https://github.com/termux/termux-app/releases", "Termux Release 列表"},
            {"ollama", "https://github.com/ollama/ollama/releases", "Ollama Release 列表"},
            {"git", "https://git-scm.com/downloads", "Git 官方下载页"},
            {"mysql", "https://dev.mysql.com/downloads/mysql/", "MySQL 官方下载页"},
            {"postgres", "https://www.postgresql.org/download/", "PostgreSQL 官方下载页"},
            {"redis", "https://redis.io/downloads/", "Redis 官方下载页"},
            {"docker", "https://docs.docker.com/engine/release-notes/", "Docker Engine 发布说明"},
    };

    private OfficialSites() {
    }

    /** 按问题里出现的技术名，返回最多 n 条官方目录页（去重）。 */
    public static List<String> direct(String question, int n) {
        List<String> out = new ArrayList<String>();
        if (question == null || n <= 0) return out;
        String q = question.toLowerCase(Locale.US);
        for (String[] row : TABLE) {
            if (out.size() >= n) break;
            String key = row[0];
            if (!containsWord(q, key)) continue;
            String url = row[1];
            if (out.contains(url)) continue;
            out.add(url);
        }
        return out;
    }

    /** 说明文案，写进日志用。 */
    public static String label(String url) {
        for (String[] row : TABLE) {
            if (row[1].equals(url)) return row[2];
        }
        return "官方目录页";
    }

    /**
     * 词边界判断：避免 "go" 命中 "google"/"django"、"git" 命中 "digital" 这类误配。
     * 英文按前后非字母数字边界，中文按直接包含。
     */
    private static boolean containsWord(String hay, String word) {
        if (word.length() == 0) return false;
        if (!word.matches("[a-z0-9.\\-]+")) return hay.contains(word);
        int from = 0;
        while (true) {
            int i = hay.indexOf(word, from);
            if (i < 0) return false;
            boolean leftOk = i == 0 || !Character.isLetterOrDigit(hay.charAt(i - 1));
            int end = i + word.length();
            boolean rightOk = end >= hay.length() || !Character.isLetterOrDigit(hay.charAt(end));
            if (leftOk && rightOk) return true;
            from = i + 1;
        }
    }
}
