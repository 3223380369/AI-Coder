package com.codeagent.local.tool;

import com.codeagent.local.*;

import org.json.JSONObject;

import java.util.ArrayList;
import java.util.LinkedHashMap;
import java.util.List;

/**
 * 工具登记表。新能力在这里登记一行就能被主循环调用，不用再改 Agent。
 */
public class Tools {

    private static final LinkedHashMap<String, Tool> MAP = new LinkedHashMap<String, Tool>();

    static {
        add(new ToolEdit());
        add(new ToolEditMany());
        add(new ToolFind());
        add(new ToolGrep());
        add(new ToolStat());
        add(new ToolMove());
        add(new ToolDelete());
        add(new ToolDoc());
        add(new ToolImageEdit());
        add(new ToolSay());
        add(new ToolShot());
    }

    public static void add(Tool t) {
        if (t != null && t.name() != null) MAP.put(t.name().toUpperCase(java.util.Locale.US), t);
    }

    /** 按指令名取工具；没有就返回 null，让主循环继续走老的判断分支。 */
    public static Tool get(String name) {
        if (name == null) return null;
        return MAP.get(name.trim().toUpperCase(java.util.Locale.US));
    }

    /** 全部登记过的指令名，调试与自检用。 */
    public static List<String> names() {
        return new ArrayList<String>(MAP.keySet());
    }

    /** 某条指令的危险等级：1 只看不改、2 动文件、3 联网取外部内容；没登记返回 0。 */
    public static int levelOf(String name) {
        Tool t = get(name);
        return t == null ? 0 : t.level();
    }

    /** 按分组列出全部工具，给设置页的“能做什么”清单用。 */
    public static String catalog() {
        LinkedHashMap<String, List<String>> byGroup = new LinkedHashMap<String, List<String>>();
        for (Tool t : MAP.values()) {
            String g = t.group();
            List<String> list = byGroup.get(g);
            if (list == null) {
                list = new ArrayList<String>();
                byGroup.put(g, list);
            }
            String lv = t.level() == 1 ? "只读" : (t.level() == 2 ? "改文件" : "联网");
            list.add(t.name() + "（" + lv + "）");
        }
        StringBuilder sb = new StringBuilder();
        for (String g : byGroup.keySet()) {
            if (sb.length() > 0) sb.append('\n');
            sb.append(g).append("：");
            List<String> l = byGroup.get(g);
            for (int i = 0; i < l.size(); i++) {
                if (i > 0) sb.append("、");
                sb.append(l.get(i));
            }
        }
        return sb.toString();
    }

    /** 拼进系统提示词：每条一行。 */
    public static String help() {
        StringBuilder sb = new StringBuilder();
        for (Tool t : MAP.values()) {
            sb.append(t.help()).append('\n');
        }
        return sb.toString();
    }

    /** 把正文里的 json 解析成对象；容错：前后有多余空白、带 json 语言标记都能吃下。 */
    public static JSONObject json(String body) throws Exception {
        return new JSONObject(cleanJson(body, false));
    }

    public static org.json.JSONArray jsonArray(String body) throws Exception {
        return new org.json.JSONArray(cleanJson(body, true));
    }

    private static String cleanJson(String body, boolean array) {
        if (body == null) return array ? "[]" : "{}";
        String s = body.trim();
        if (s.startsWith("```")) {
            int nl = s.indexOf('\n');
            if (nl > 0) s = s.substring(nl + 1);
            int close = s.lastIndexOf("```");
            if (close > 0) s = s.substring(0, close);
        }
        // 去掉开头的语言标记（json / JSON）
        if (s.regionMatches(true, 0, "json", 0, 4)) {
            s = s.substring(4).trim();
        }
        return s.trim();
    }

    /** 数一段文本在另一段里出现几次（不重叠）。 */
    public static int countOf(String text, String needle) {
        if (text == null || needle == null || needle.length() == 0) return 0;
        int n = 0, i = 0;
        while (true) {
            int k = text.indexOf(needle, i);
            if (k < 0) break;
            n++;
            i = k + needle.length();
        }
        return n;
    }

    /** 出现位置的行号（1 起），用于告诉模型「你给的片段不唯一，分别在第几行」。 */
    public static String linesOf(String text, String needle, int limit) {
        StringBuilder sb = new StringBuilder();
        int i = 0, line = 1, shown = 0;
        while (true) {
            int k = text.indexOf(needle, i);
            if (k < 0) break;
            line += countChar(text, i, k, '\n');
            if (shown < limit) {
                if (shown > 0) sb.append('、');
                sb.append(line);
                shown++;
            }
            i = k + needle.length();
        }
        return sb.toString();
    }

    private static int countChar(String s, int from, int to, char ch) {
        int n = 0;
        for (int i = from; i < to && i < s.length(); i++) if (s.charAt(i) == ch) n++;
        return n;
    }

    /** glob → 正则：* 不跨目录，? 单字符，** 跨目录。 */
    public static java.util.regex.Pattern glob(String pattern) {
        StringBuilder re = new StringBuilder();
        for (int i = 0; i < pattern.length(); i++) {
            char ch = pattern.charAt(i);
            if (ch == '*') {
                if (i + 1 < pattern.length() && pattern.charAt(i + 1) == '*') {
                    re.append(".*");
                    i++;
                } else {
                    re.append("[^/]*");
                }
            } else if (ch == '?') {
                re.append("[^/]");
            } else if ("\\.[]{}()+-^$|".indexOf(ch) >= 0) {
                re.append('\\').append(ch);
            } else {
                re.append(ch);
            }
        }
        return java.util.regex.Pattern.compile("(?i)^" + re + "$");
    }
}
