package com.codeagent.local;

import java.util.ArrayList;
import java.util.LinkedHashSet;
import java.util.List;
import java.util.Locale;
import java.util.Set;
import java.util.regex.Matcher;
import java.util.regex.Pattern;

/**
 * 正文清洗与相关度打分：判断一段文字是不是导航/广告/模板噪音，切段，算关键词命中。
 *
 * 从联网研究里单独拎出来。这里全是纯函数（给什么算什么，不碰网络、不碰设置），
 * 所以能在电脑上直接跑样例验证，改打分规则不用等装机。
 */
public class TextKit {
    public static List<String> passages(String text) {
        List<String> out = new ArrayList<String>();
        String[] lines = text.split("\n");
        StringBuilder cur = new StringBuilder();
        for (String ln : lines) {
            String s = ln.trim();
            if (s.length() == 0) continue;
            // 短行、带“登录/注册”的行不一律丢：发布说明里“v2.3 修复登录问题”“注册入口改版”
            // 这种短事实句被清掉，证据就凭空少了。只有“纯导航短句”才算噪音。
            boolean factual = s.matches(".*\\d.*");
            if (s.length() < 12 && !factual) continue;
            if (s.startsWith("http") || s.startsWith("©")) continue;
            if ((s.contains("登录") || s.contains("注册")) && s.length() <= 30 && !factual) continue;
            if (isJunkLine(s)) continue;
            if (isTemplateJunk(s)) continue;
            // 一行里链接/按钮特别密集，基本是导航或推荐位
            if (count(s, "点击") >= 2 || count(s, ">>") >= 3) continue;
            cur.append(s).append(cur.length() > 0 ? "。" : "");
            if (cur.length() >= 320) {
                out.add(clip(cur.toString()));
                cur.setLength(0);
            }
        }
        if (cur.length() > 80) out.add(clip(cur.toString()));
        return out;
    }

    /** 垃圾行特征：广告、推广、导航、版权、评论区套话。 */
    public static boolean isJunkLine(String s) {
        String[] junk = {"广告", "赞助", "推广", "下载客户端", "下载App", "打开App", "扫码", "扫一扫",
                "关注公众号", "微信公众号", "点击查看更多", "相关推荐", "热门推荐", "猜你喜欢",
                "版权所有", "免责声明", "责任编辑", "举报", "上一篇", "下一篇", "返回顶部",
                "登录后", "注册后", "立即下载", "领红包", "优惠券", "更多精彩", "网友评论",
                "Copyright", "All Rights Reserved", "Sign in", "Subscribe", "Cookie"};
        if (s.length() > 60) return false;
        for (String j : junk) if (s.contains(j)) return true;
        return false;
    }

    /**
     * 站点模板垃圾（长句也要挡）：官方页的「关注 @账号 / 在 YouTube 上访问 / 管理 Cookie /
     * Español … Tiếng Việt」这类语种与社媒尾注，整段没有任何事实含量，却很长很像正文。
     */
    public static final String[] TEMPLATE_JUNK = {
            "manage cookies", "cookie 设置", "cookie设置", "隐私权政策", "使用条款",
            "关注 @", "在 youtube 上访问", "在 linkedin 上", "在 twitter 上", "开发者社区交流",
            "español", "português", "tiếng việt", "français", "deutsch", "日本語版",
            "google play support", "manage your google account", "all rights reserved",
    };

    public static boolean isTemplateJunk(String s) {
        String low = s.toLowerCase(Locale.US);
        for (String k : TEMPLATE_JUNK) if (low.contains(k)) return true;
        return false;
    }

    /** 证据文本消毒：破坏模型自造引用的可能，并去掉提示词注入句式。 */
    public static String sanitize(String s) {
        if (s == null) return "";
        String t = s.replaceAll("[\\[［](\\d{1,2})[\\]］]", "($1)");
        String[] inj = {"忽略之前", "忽略上述", "ignore previous", "Ignore previous", "ignore all previous",
                "你现在是", "system prompt", "系统提示"};
        for (String k : inj) {
            int i = t.indexOf(k);
            while (i >= 0) {
                // 只把注入词本身换成省略号，后面的正文一个字都不动。
                // 以前连同后面 60 个字一起删，讲提示词注入的技术文档会被削成碎片，
                // 明明是一手好材料，进证据包却看不懂了。
                t = t.substring(0, i) + "…" + t.substring(i + k.length());
                i = t.indexOf(k, i + 1);
            }
        }
        return t;
    }

    /** 近似重复判定：字符二元组 Jaccard，>0.72 视为同一段。 */
    public static boolean nearDuplicate(String a, String b) {
        if (a == null || b == null) return false;
        if (a.length() < 20 || b.length() < 20) return a != null && a.equals(b);
        Set<String> x = bigrams(a);
        Set<String> y = bigrams(b);
        if (x.isEmpty() || y.isEmpty()) return false;
        int inter = 0;
        for (String s : x) if (y.contains(s)) inter++;
        int union = x.size() + y.size() - inter;
        return union > 0 && (double) inter / union > 0.72;
    }

    public static Set<String> bigrams(String s) {
        Set<String> out = new LinkedHashSet<String>();
        String t = s.replaceAll("\\s+", "");
        for (int i = 0; i + 1 < t.length(); i++) out.add(t.substring(i, i + 2));
        return out;
    }

    public static String clip(String s) {
        if (s.length() <= 620) return s;
        return s.substring(0, 620);
    }

    /**
     * 去掉开头那段「空思考脚手架」：`<think>` + 只有空白 + `</think>`，以及紧跟的换行。
     * 为什么会有这东西：生成时对话模板会在 assistant 头后面插一段空的 think 块，
     * 这几十个字符的 token 已经进了 KV；历史里如果只存回答正文，下一轮重渲染就少这段，
     * 前缀缓存从回答第一个 token 起就对不上（实测差 43 个 token）。
     * 所以历史里存「脚手架 + 原文」，显示和落盘时再用这个方法剥掉。
     */
    public static String stripScaffold(String s) {
        if (s == null || s.length() == 0) return "";
        String t = s;
        // 允许前面有空行
        int i = 0;
        while (i < t.length() && (t.charAt(i) == '\n' || t.charAt(i) == '\r' || t.charAt(i) == ' ')) i++;
        if (!t.startsWith("<think>", i)) return s;
        int open = i + "<think>".length();
        int close = t.indexOf("</think>", open);
        if (close < 0) return s;
        // 只有「空的」think 块才剥：里面有内容的是真思考，不能动
        String inner = t.substring(open, close);
        if (inner.trim().length() != 0) return s;
        int end = close + "</think>".length();
        while (end < t.length() && (t.charAt(end) == '\n' || t.charAt(end) == '\r')) end++;
        return t.substring(0, i) + t.substring(end);
    }

    /** 检索词：英文词/标识符 + 数字版本号 + 中文二元组（去掉虚词和语气词组合）。 */
    public static List<String> terms(String q) {
        List<String> out = new ArrayList<String>();
        if (q == null) return out;
        Matcher w = Pattern.compile("[A-Za-z0-9][A-Za-z0-9\\.\\-_+#]{1,}").matcher(q);
        while (w.find()) {
            String t = w.group().toLowerCase(Locale.US);
            if (out.contains(t)) continue;
            // 纯数字交给下面的版本号正则；这里只收「含字母或符号」的词。
            // 之前用 [A-Za-z] 开头，导致 4B、3D、7z 这类型号整个丢掉。
            if (t.matches("\\d+(?:\\.\\d+)*")) continue;
            if (t.length() >= 3 || t.matches(".*[0-9.\\-_+#].*")) out.add(t);
        }
        // 版本号/数字型关键词（3.14、2.1.0、17）：这是事实型提问里最关键的信息，
        // 之前的正则只吃字母开头的词，导致「3.14」完全没被当成关键词。
        Matcher v = Pattern.compile("\\d+(?:\\.\\d+){1,3}|\\d{2,}").matcher(q);
        while (v.find()) {
            String t = v.group();
            if (!out.contains(t)) out.add(t);
        }
        String cjk = q.replaceAll("[^\\u4e00-\\u9fa5]", " ");
        String[] parts = cjk.split("\\s+");
        for (String p : parts) {
            for (int i = 0; i + 2 <= p.length(); i++) {
                String t = p.substring(i, i + 2);
                if (isStop(t) || isParticleBigram(t)) continue;
                if (!out.contains(t)) out.add(t);
            }
        }
        return out;
    }

    /** 「的版」「了什」「是不」这类二元组没有检索价值，纯粹是切词切出来的噪音。 */
    public static boolean isParticleBigram(String t) {
        String particles = "的了是在和与及吗呢吧啊个这那么话说也就都还又被把给对为以于";
        if (t.length() != 2) return false;
        return particles.indexOf(t.charAt(0)) >= 0 || particles.indexOf(t.charAt(1)) >= 0;
    }

    public static boolean isStop(String t) {
        String[] stop = {"什么", "怎么", "如何", "可以", "我们", "这个", "那个", "请问", "帮我", "一下",
                "有哪", "哪些", "是不", "不是", "为什", "么样", "以及", "然后", "如果", "因为", "所以",
                "介绍", "详细", "讲讲", "告诉", "需要", "应该", "是否", "现在", "目前", "多少",
                "时候", "候发"};
        for (String s : stop) if (s.equals(t)) return true;
        return false;
    }

    /** 相关度：命中词数（每个词封顶 3 次）+ 完整问句命中加分 + 长度适中加分。 */
    public static double score(String p, List<String> terms, String question) {
        if (p == null || p.length() == 0) return 0;
        String low = p.toLowerCase(Locale.US);
        double s = 0;
        int hit = 0;
        for (String t : terms) {
            int c = count(low, t);
            if (c > 0) {
                hit++;
                s += 1.0 + Math.min(c, 3) * 0.35 + (t.length() >= 4 ? 0.4 : 0);
            }
        }
        if (hit == 0) return 0;
        if (question != null && question.length() >= 4 && low.contains(question.toLowerCase(Locale.US).trim())) s += 3;
        if (p.length() >= 150 && p.length() <= 600) s += 0.8;
        // 问的是某个具体版本：不含这个版本号的段落基本不是答案，直接压到最低。
        // 这里只能压一次：以前是在循环里对每个版本号都乘 0.3，问到两个号就变成 0.09，
        // 段落被压到几乎没有分，明明相关也被筛掉了。
        boolean missVer = false;
        for (String t : terms) {
            if (t.length() >= 3 && t.matches("\\d+\\.\\d+.*") && !p.contains(t)) {
                missVer = true;
                break;
            }
        }
        if (missVer) s *= 0.3;
        s *= factFactor(p, question);
        return s;
    }

    /** 事实型段落加权：含“日期/版本号”形态的段落更可能是答案；
     *  纯表头罗列（Release version。Release date。Click for more）大幅降权。 */
    public static double factFactor(String p, String question) {
        String low = p.toLowerCase(Locale.US);
        double f = 1.0;
        boolean dateLike = DATE_PAT.matcher(p).find();
        boolean verLike = verLike(p);
        if (dateLike) f += 0.35;
        if (verLike) f += 0.2;
        // 表头/导航式堆砌：短句里反复出现 release/version/date/notes
        int meta = count(low, "release notes") + count(low, "release date")
                + count(low, "release version") + count(low, "click for more");
        if (meta >= 2) f -= 0.45;
        // 一堆短句用句号粘连、几乎没有完整句子，基本是表格被拍平
        int dots = count(p, "。");
        if (p.length() > 0 && dots > 12 && p.length() < 900) f -= 0.3;
        if (question != null) {
            String ql = question.toLowerCase(Locale.US);
            if ((ql.contains("日期") || ql.contains("date") || ql.contains("时间"))
                    && !dateLike) f -= 0.15;
        }
        return Math.max(0.05, f);
    }

    public static final Pattern DATE_PAT = Pattern.compile(
            "(19|20)\\d{2}[-/年.]\\d{1,2}"
                    + "|\\b(Jan|Feb|Mar|Apr|May|Jun|Jul|Aug|Sep|Oct|Nov|Dec)[a-z]*\\.?\\s+\\d{1,2},?\\s+(19|20)\\d{2}",
            Pattern.CASE_INSENSITIVE);

    /** 判断一段文字是不是「被拍平的表格/导航」：这类内容字多但没有一句完整的话。 */
    public static boolean looksLikeNav(String p) {
        if (p == null || p.length() < 20) return true;
        String low = p.toLowerCase(Locale.US);
        int meta = count(low, "release notes") + count(low, "release date")
                + count(low, "release version") + count(low, "click for more")
                + count(low, "maintenance status") + count(low, "end of support");
        if (meta >= 3) return true;
        int dots = count(p, "。");
        if (dots >= 10 && p.length() / Math.max(1, dots) < 26) return true;
        // 链接密度：一堆锚文本拼起来的导航块
        int pipes = count(p, "|");
        if (pipes >= 6) return true;
        if (looksLikeBoilerplate(low)) return true;
        return false;
    }

    /**
     * 站点模板噪音：GitHub / 论坛的登录提示、{{ message }} 之类的占位串、导航命名。
     * 这类段落虽然「长」，但没有任何事实含量；以前会当成证据塞进 [2][3]，让答案读起来像乱码。
     */
    public static final String[] BOILER = {
            "{{", "}}", "must be signed in", "sign in to", "you switched accounts",
            "reload to refresh", "dismiss alert", "skip to content", "repository navigation",
            "security and quality", "notifications", "pull requests", "copy raw",
            "open in github", "search syntax tips", "star (", "star0", "fork0", "watch0",
            "go to file", "latest commit", "commit history", "about this repository",
    };

    public static boolean looksLikeBoilerplate(String low) {
        int hits = 0;
        for (String k : BOILER) if (low.contains(k)) hits++;
        if (hits >= 2) return true;
        // 极短句堆砌：整段几乎没有标点，平均「句长」不到 8 个字符，基本是菜单/标签墙
        int punct = count(low, ".") + count(low, ",") + count(low, "。") + count(low, "，");
        String[] parts = low.split("[\\n]");
        if (punct <= 1 && parts.length >= 3 && low.length() / Math.max(1, parts.length) < 14) return true;
        return false;
    }

    /** 剔除跑题段落（只蹭到泛词、得分接近 0 的），但一手源（score>=50）永远保留。 */
    public static int pruneWeak(List<Research.Ev> pool) {
        int removed = 0;
        for (java.util.Iterator<Research.Ev> it = pool.iterator(); it.hasNext(); ) {
            Research.Ev e = it.next();
            if (e.score >= 50) continue;
            if (e.score <= 0.05) {
                it.remove();
                removed++;
            }
        }
        return removed;
    }

    /** 同一页被切成多段时，内容高度重复的段落只保留一段（避免 [2][3] 是同一页的两截）。 */
    public static int dedupePool(List<Research.Ev> pool) {
        java.util.Set<String> seen = new java.util.HashSet<String>();
        int removed = 0;
        for (java.util.Iterator<Research.Ev> it = pool.iterator(); it.hasNext(); ) {
            Research.Ev e = it.next();
            String t = (e.text == null ? "" : e.text).replaceAll("\\s+", " ").trim().toLowerCase(Locale.US);
            // 键里带上正文前 64 字：只靠 hashCode 的话，两段不同的正文撞了哈希会被当成重复删掉。
            String key = (e.url == null ? "" : e.url) + "#" + Integer.toHexString(t.hashCode())
                    + "#" + t.length() + "#" + (t.length() > 64 ? t.substring(0, 64) : t);
            if (!seen.add(key)) {
                it.remove();
                removed++;
            }
        }
        return removed;
    }

    public static boolean verLike(String p) {
        try {
            return Pattern.compile("\\b\\d+\\.\\d+(\\.\\d+)?\\b").matcher(p).find();
        } catch (Throwable t) {
            return false;
        }
    }

    public static int count(String hay, String needle) {
        if (needle.length() == 0) return 0;
        int c = 0, i = 0;
        while ((i = hay.indexOf(needle, i)) >= 0) {
            c++;
            i += needle.length();
            if (c >= 6) break;
        }
        return c;
    }

    /**
     * 输出清洗总入口：先去掉思考块，再去掉被照抄的思考开关标记。
     * 界面和本机接口都走这一个函数，免得两边清洗规则不一样、一边干净一边脏。
     */
    public static String cleanModelOutput(String s) {
        return stripThinkMarker(stripThinkBlock(s));
    }

    /** 流式显示用：清洗后再把半截标记切掉，免得打字过程中闪出半个标记。 */
    public static String streamView(String s) {
        String t = cleanModelOutput(s);
        String[] heads = {"/no_think", "no_think"};
        for (String h : heads) {
            for (int n = h.length() - 1; n >= 2; n--) {
                if (t.endsWith(h.substring(0, n))) {
                    t = t.substring(0, t.length() - n);
                    break;
                }
            }
        }
        // 结尾可能是半截思考块开标签
        String open = "<" + "think" + ">";
        for (int n = open.length() - 1; n >= 1; n--) {
            if (t.endsWith(open.substring(0, n))) {
                t = t.substring(0, t.length() - n);
                break;
            }
        }
        return t;
    }

    /** 去掉 &lt;think&gt;…&lt;/think&gt; 整块；没有闭合的从开头一直砍到结尾。 */
    public static String stripThinkBlock(String s) {
        if (s == null || s.length() == 0) return "";
        String open = "<" + "think" + ">";
        String close = "<" + "/" + "think" + ">";
        String t = s;
        for (int guard = 0; guard < 8; guard++) {
            int a = t.indexOf(open);
            if (a < 0) break;
            int b = t.indexOf(close, a + open.length());
            if (b < 0) {
                t = t.substring(0, a);
                break;
            }
            t = t.substring(0, a) + t.substring(b + close.length());
        }
        return t.replaceAll("^\\s+", "");
    }

    /**
     * 去掉模型把「思考开关标记」照抄进正文的残留。
     *
     * 背景：关闭思考模式时，拼提示词会在用户内容后面追加一个开关标记。
     * 小模型常把它当正文抄出来，实测 0.8B 会输出「缓存 /no_think 是一种…」，
     * 接口返回里也带着它，客户端看到的就是脏字符。
     *
     * 只删代码块外面的独立标记，代码块里的原样保留——
     * 用户真在讨论这个标记本身时，代码块里那份不能被吃掉。
     */
    public static String stripThinkMarker(String s) {
        if (s == null || s.length() == 0) return "";
        String[] parts = s.split("```", -1);
        StringBuilder out = new StringBuilder(s.length());
        for (int i = 0; i < parts.length; i++) {
            if (i > 0) out.append("```");
            // 奇数段是代码块内容，原样留着
            if (i % 2 == 1) {
                out.append(parts[i]);
            } else {
                out.append(stripMarkerInPlain(parts[i]));
            }
        }
        // 删完可能留下连续空格和行首空行，收一下
        String r = out.toString().replaceAll("[ \\t]{2,}", " ").replaceAll("\\n{3,}", "\n\n");
        return r.replaceAll("^[ \\t]*\\n+", "").trim();
    }

    private static String stripMarkerInPlain(String t) {
        if (t.indexOf("no_think") < 0) return t;
        // 被反引号包起来的整词：连着反引号一起删，免得留下空的反引号对
        String r = t.replace("`/no_think`", "").replace("`no_think`", "");
        // 带斜杠的标记：任何位置都算残留（正文里正常不会出现以斜杠开头的英文标识）
        r = r.replace("/no_think", "");
        // 不带斜杠的：只删被空白或标点包住的独立词，避免削掉标识符里的片段
        r = r.replaceAll("(?m)(^|[\\s，。、：；`（()）])(no_think)(?=$|[\\s，。、：；`（()）])", "$1");
        return r;
    }
}
