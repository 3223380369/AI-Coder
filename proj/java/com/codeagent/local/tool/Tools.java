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
        add(new ToolImageGen());
        add(new ToolSay());
        add(new ToolMusicGen());
        add(new ToolVideoGen());
        add(new ToolShot());
        add(new ToolSubAgent());
        add(new ToolWeb());
        add(new ToolMem());
        add(new ToolCatalog());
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

    // ---------------------------------------------------------------- 按需注入
    //
    // 以前 13 条工具说明每轮全量进系统提示词（1660 字符），其中网页渲染、改图、语音、
    // 子智能体这 5 条（989 字符）绝大多数轮次根本用不到，却要跟着一起 prefill。
    // 现在拆成两类：
    //   · 核心工具（文件与代码，671 字符）每轮都在——它们天天用、说明也短；
    //   · 低频工具只在“本轮问题指向它”时，把完整写法追加到本轮用户消息末尾。
    // 这样系统提示词前缀保持稳定（利于 KV 复用），低频工具的写法又不会缺失。

    /** 每轮固定注入的核心工具：文件与代码类，加上「取写法」的入口。 */
    private static final java.util.Set<String> CORE = new java.util.HashSet<String>(
            java.util.Arrays.asList("EDIT", "EDITALL", "FIND", "GREP", "STAT", "MOVE", "DEL", "DOC", "TOOLS"));

    /** 核心工具的完整说明：进系统提示词，每轮都在。 */
    public static String helpCore() {
        StringBuilder sb = new StringBuilder();
        for (Tool t : MAP.values()) {
            if (CORE.contains(t.name().toUpperCase(java.util.Locale.US))) sb.append(t.help()).append('\n');
        }
        return sb.toString();
    }

    /**
     * 工具的一句话用途：目录里带这句，模型才知道这个工具能干什么；
     * 只列名字等于没信息，模型只能猜或者干脆不用。
     */
    public static String brief(String n) {
        if (n == null) return "";
        if ("RENDER".equals(n)) return "<<RENDER: 网址>> 渲染取正文/截图";
        if ("IMGEDIT".equals(n)) return "<<IMGEDIT: 文件名 | 操作>> 改图";
        if ("IMAGE".equals(n)) return "<<IMAGE: 描述>> 生成图片（本地扩散优先，成品进相册）";
        if ("SAY".equals(n)) return "<<SAY: 文字>> 转语音存文件";
        if ("MUSIC".equals(n)) return "<<MUSIC: 描述 | 秒数>> 手机本地合成音乐";
        if ("VIDEO".equals(n)) return "<<VIDEO: 描述 | 秒数>> 电脑出片、手机取回";
        if ("SUBAGENT".equals(n)) return "<<SUBAGENT: 角色 | 任务>> 派小模型";
        if ("WEB".equals(n)) return "<<WEB: 指令>> 浏览器翻页点链接";
        if ("MEM".equals(n)) return "<<MEM: 关键词>> 查长期记忆";
        if ("TOOLS".equals(n)) return "<<TOOLS: 名字>> 取完整写法";
        return "";
    }

    /** 低频工具只留一行「名字（用途）」索引：让模型知道有这些能力，但不把参数说明全塞进每轮提示词。 */
    public static String indexRest() {
        StringBuilder sb = new StringBuilder();
        for (Tool t : MAP.values()) {
            String n = t.name().toUpperCase(java.util.Locale.US);
            if (CORE.contains(n)) continue;
            if (sb.length() > 0) sb.append(" · ");
            sb.append(n);
            String b = brief(n);
            if (b.length() > 0) sb.append('(').append(b).append(')');
        }
        if (sb.length() == 0) return "";
        return "其余工具（照括号里格式发，细节发 <<TOOLS: 名字>> 看）：" + sb + "。\n";
    }

    /** 本轮问题指向哪个低频工具，就把它的完整说明取出来，交给调用方追加到用户消息末尾。 */
    public static String forText(String userText) {
        if (userText == null || userText.length() == 0) return "";
        String t = userText.toLowerCase(java.util.Locale.US);
        StringBuilder sb = new StringBuilder();
        for (Tool tool : MAP.values()) {
            String n = tool.name().toUpperCase(java.util.Locale.US);
            if (CORE.contains(n) || !wanted(n, t)) continue;
            sb.append(tool.help()).append('\n');
        }
        if (sb.length() == 0) return "";
        return "\n\n【本轮可用的工具写法】\n" + sb;
    }

    /** 名字 → 触发词。只认这几种明确说法，避免“说一句带关键词的话就被改道”。 */
    private static boolean wanted(String n, String t) {
        if ("RENDER".equals(n)) return has(t, "截图", "截屏", "渲染", "抓不到", "是空壳", "网页里点", "翻页", "点开链接", "点这个链接");
        if ("IMGEDIT".equals(n)) return has(t, "改图", "修图", "裁剪", "缩放", "旋转", "滤镜", "马赛克", "水印", "压缩图片", "图片编辑", "图片改");
        if ("IMAGE".equals(n)) return has(t, "生成图", "画一张", "画一张图", "画个", "出一张", "出张图", "生图", "文生图",
                "插画", "海报", "壁纸", "封面图", "生成图片", "生成一张图", "画一张图片", "配图");
        if ("SAY".equals(n)) return has(t, "朗读", "念一下", "读出来", "读一遍", "语音合成", "配音", "生成语音");
        if ("MUSIC".equals(n)) return has(t, "音乐", "曲子", "配乐", "bgm", "作曲", "旋律", "来一段", "伴奏");
        if ("VIDEO".equals(n)) return has(t, "视频", "短片", "片头", "分镜", "剪辑", "mv", "动画");
        if ("SUBAGENT".equals(n)) return has(t, "子智能体", "子模型", "分派", "交给另一个模型", "分工给");
        if ("WEB".equals(n)) return has(t, "浏览器", "点链接", "填表", "搜索框", "网页操作", "跑脚本", "lightpanda");
        if ("MEM".equals(n)) return has(t, "长期记忆", "以前的记忆", "我之前说过", "我的习惯偏好");
        return false;
    }

    private static boolean has(String t, String... words) {
        for (String w : words) {
            if (t.contains(w)) return true;
        }
        return false;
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
