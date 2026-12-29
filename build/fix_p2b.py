# -*- coding: utf-8 -*-
import io, sys, os
BASE = r'D:\codeagent\proj\java\com\codeagent\local'
def load(n):
    with io.open(os.path.join(BASE, n), 'r', encoding='utf-8') as f:
        return f.read()
def save(n, s):
    with io.open(os.path.join(BASE, n), 'w', encoding='utf-8', newline='') as f:
        f.write(s)
def rep(s, old, new, tag):
    c = s.count(old)
    if c != 1:
        print('FAIL[%s] count=%d' % (tag, c)); sys.exit(1)
    print('OK  [%s]' % tag)
    return s.replace(old, new)

# ---------- 24. 相对路径链接别硬补成 DDG 域名（百度/搜狗的会抓错页） ----------
s = load('BrowserController.java')
s = rep(s,
'''        if (s.startsWith("//")) return "https:" + s;
        if (s.startsWith("/")) return "https://lite.duckduckgo.com" + s;
        return s;''',
'''        if (s.startsWith("//")) return "https:" + s;
        if (s.startsWith("/")) {
            // 只有从 DuckDuckGo 结果页解析出来的相对链接才补 DDG 域名。
            // 以前不分来源一律补，百度/搜狗结果里的 /link?url=... 会被拼成 duckduckgo 的地址，
            // 抓回来的是错误页面（甚至是 DDG 的搜索页），证据直接跑偏。
            // 现在返回空串，由调用方按「无效链接」丢弃——宁可少一条，也不要一条错的。
            return "";
        }
        return s;''', 'bc-relative')

# ---------- 25. 导航行判定别把代码行和含斜杠的短句当导航删 ----------
s = rep(s,
'''        if (sep == 0) return false;
        if (s.contains("首页") || s.contains("导航") || s.contains("栏目") || s.contains("当前位置")) return true;
        if (sep >= 3 && s.length() <= 45) return true;
        return s.matches("^[\\\\s\\\\d\\\\-—|>»/·]+$");''',
'''        if (sep == 0) return false;
        if (s.contains("首页") || s.contains("导航") || s.contains("栏目") || s.contains("当前位置")) return true;
        if (sep >= 3 && s.length() <= 45) {
            // 导航串的特征是「切成好几段、每段都很短」（首页 / 分类 / 正文）。
            // 以前只看分隔符数量和总长，像 if (a/b/c) return x; 这种代码行、
            // 以及含路径的短句都会被误当导航删掉。
            String[] segs = s.split("[|>»/·›]+");
            int nonEmpty = 0, total = 0;
            for (String sg : segs) {
                String t = sg.trim();
                if (t.length() > 0) {
                    nonEmpty++;
                    total += t.length();
                }
            }
            if (nonEmpty >= 3 && total / Math.max(1, nonEmpty) <= 12) return true;
        }
        return s.matches("^[\\\\s\\\\d\\\\-—|>»/·]+$");''', 'bc-navline')

# ---------- 26. 去重不要每行都回溯整串（长页面会变成平方级） ----------
s = rep(s,
'''        StringBuilder sb = new StringBuilder();
        String[] lines = text.split("\\n");
        for (String ln : lines) {
            String s = ln.trim();''',
'''        StringBuilder sb = new StringBuilder();
        String lastKept = "";
        String[] lines = text.split("\\n");
        for (String ln : lines) {
            String s = ln.trim();''', 'bc-lastline')
s = rep(s,
'''            if (!drop && sb.length() > 0) {
                // 连续重复的行（标题在正文里被重复两三遍）只留一次
                int tail = sb.lastIndexOf("\\n");
                if (tail >= 0 && sb.substring(tail + 1).equals(s)) drop = true;
            }
            if (!drop) sb.append(s).append('\\n');''',
'''            if (!drop && s.equals(lastKept)) {
                // 连续重复的行（标题在正文里被重复两三遍）只留一次。
                // 以前每行都对整个累积串做一次 lastIndexOf + substring，页面一长就是平方级，
                // 抓长文档时抽取会明显变慢；记一个「上一行保留了什么」就够了。
                drop = true;
            }
            if (!drop) {
                sb.append(s).append('\\n');
                lastKept = s;
            }''', 'bc-dedupe')
save('BrowserController.java', s)

# ---------- 27. 带 $ 选项的广告规则别当无条件屏蔽 ----------
s = load('AdBlock.java')
s = rep(s,
'''                int dollar = s.indexOf('$');
                if (dollar > 2) s = s.substring(0, dollar);
                int caret = s.indexOf('^');
                String host = caret > 2 ? s.substring(2, caret) : "";
                if (host.length() < 4) continue;
                if (host.contains("/") || host.contains("*") || host.contains("$")
                        || host.contains("|") || host.contains("?")) continue;
                if (s.indexOf('$') >= 0) continue;           // 带选项的规则先不处理''',
'''                // 带 $third-party / $script 这类选项的规则：选项本身决定「只挡第三方」或「只挡脚本」，
                // 我们还不支持按选项判。以前是先切掉 $ 后面、再判断「有没有 $」，第二步永远为假，
                // 于是这些规则被当成「无条件屏蔽整站」，把第一方请求也挡了（登录、图片全挂）。
                // 现在直接跳过，宁缺勿错杀。
                if (s.indexOf('$') > 2) continue;
                int caret = s.indexOf('^');
                String host = caret > 2 ? s.substring(2, caret) : "";
                if (host.length() < 4) continue;
                if (host.contains("/") || host.contains("*")
                        || host.contains("|") || host.contains("?")) continue;''', 'adblock-dollar')
save('AdBlock.java', s)
print('done-part7')
