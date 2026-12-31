package com.codeagent.local;

import java.net.URLEncoder;
import java.text.SimpleDateFormat;
import java.util.ArrayList;
import java.util.Date;
import java.util.List;
import java.util.Locale;
import java.util.regex.Matcher;
import java.util.regex.Pattern;

/**
 * 事实直答预取：日期、金价、汇率、天气这类“有确定答案”的问题，
 * 先由程序把真实数字取回来，再让模型只用中文讲清楚。
 *
 * <p>电脑版一直能答这类问题，靠的就是这条路：主程序先取数，再把资料递给模型，
 * 模型不需要会发任何指令。手机上以前是让模型自己发 {@code << >>} 指令去查，
 * 4B 级模型经常把指令吐成半截乱码，于是用户看到的是一串废字符。</p>
 */
public final class Facts {

    private Facts() {}

    private static final Pattern GOLD = Pattern.compile("金价|黄金|金条|银价|白银|xau|xag", Pattern.CASE_INSENSITIVE);
    private static final Pattern FX = Pattern.compile("汇率|兑换|换汇|兑美元|兑人民币|多少人民币|多少美元");
    private static final Pattern WEATHER = Pattern.compile("天气|气温|下雨|降雨|下雪|温度|晴天|阴天|多云|风力");
    private static final Pattern DATE_ASK = Pattern.compile("几号|几月几|星期几|周几|现在几点|当前时间|现在时间|今天的?日期|今天几|日期是|几点了");

    /** 常见币种中文名 → 代码。顺序按长度降序匹配，避免“新加坡元”被“元”截断。 */
    private static final String[][] CUR = {
            {"新加坡元", "SGD"}, {"人民币", "CNY"}, {"美元", "USD"}, {"美金", "USD"},
            {"欧元", "EUR"}, {"日元", "JPY"}, {"英镑", "GBP"}, {"港币", "HKD"}, {"港元", "HKD"},
            {"澳元", "AUD"}, {"加元", "CAD"}, {"瑞郎", "CHF"}, {"韩元", "KRW"}, {"卢布", "RUB"},
            {"泰铢", "THB"}, {"新台币", "TWD"},
    };

    /** 地名库对中文国外城市支持不全：查“纽约”查不到，查“New York”才有。 */
    private static final String[][] FOREIGN = {
            {"纽约", "New York"}, {"伦敦", "London"}, {"东京", "Tokyo"}, {"巴黎", "Paris"},
            {"洛杉矶", "Los Angeles"}, {"旧金山", "San Francisco"}, {"华盛顿", "Washington"},
            {"芝加哥", "Chicago"}, {"西雅图", "Seattle"}, {"波士顿", "Boston"}, {"首尔", "Seoul"},
            {"柏林", "Berlin"}, {"莫斯科", "Moscow"}, {"悉尼", "Sydney"}, {"墨尔本", "Melbourne"},
            {"多伦多", "Toronto"}, {"温哥华", "Vancouver"}, {"迪拜", "Dubai"}, {"新加坡", "Singapore"},
            {"香港", "Hong Kong"}, {"台北", "Taipei"}, {"曼谷", "Bangkok"}, {"吉隆坡", "Kuala Lumpur"},
    };

    private static final String WEATHER_NOISE = "大后天|后天|明天|明早|明晚|今天|今日|今晚|昨天|前天|本周|这周|周末"
            + "|上午|下午|中午|晚上|早上|夜里|白天|未来|三天|五天|一周|天气|气温|温度|下雨|降雨|下雪"
            + "|晴天|阴天|多云|刮风|风力|空气|质量|怎么样|如何|查询|查一下|看一下|帮我|请问|请|呢|吗|啊|的|了"
            + "|会不会|需要|穿什么|带伞|出门|适合|情况|预报|现在|最近";

    /** 本轮问题命中事实类场景时返回一段可直接塞进提示词的中文资料；否则返回空串。 */
    public static String block(String q) {
        String text = q == null ? "" : q;
        if (text.length() == 0) return "";
        StringBuilder sb = new StringBuilder();
        String now = nowLine();
        boolean any = false;

        if (DATE_ASK.matcher(text).find()) {
            sb.append(now).append('\n');
            any = true;
        }

        // “黄金周去哪玩”问的是假期，不是金价，先摘掉再判。
        String probe = text.replace("黄金周", " ");

        if (GOLD.matcher(probe).find()) {
            String g = goldBlock(probe.contains("银") || probe.toLowerCase(Locale.ROOT).contains("xag"));
            if (g.length() > 0) { sb.append(g).append('\n'); any = true; }
        } else if (FX.matcher(text).find()) {
            String f = fxBlock(text);
            if (f.length() > 0) { sb.append(f).append('\n'); any = true; }
        }

        if (WEATHER.matcher(text).find()) {
            String w = weatherBlock(text);
            if (w.length() > 0) { sb.append(w).append('\n'); any = true; }
        }

        if (!any) return "";
        return "\n\n[" + "实时数据：程序已经取回来了，直接用下面的数字回答；本轮不要再发任何以双尖括号开头的工具指令"
                + "]\n" + sb.toString().trim()
                + "\n回答要求：先说结论，再用一句话说依据（数据来自哪里、是国际盘折算还是门店价）。"
                + "禁止自己重算：不要写「×汇率÷31.1」这类算式，也不要出现上面没有的数字（上一个实测里"
                + "模型自己编出「×6.6621=23665.98 美元/盎司，再除以 31 天（约 20 个月）」，全是假的）。"
                + "金价必须说清是国际盘折算价、不是深圳门店零售价；取不到的就说没取到，不许编。"
                + "不要出现“接口”“字段”“API”这类技术词，用中文白话讲。";
    }

    private static String nowLine() {
        Date d = new Date();
        SimpleDateFormat f = new SimpleDateFormat("yyyy 年 M 月 d 日 EEEE HH:mm", Locale.CHINA);
        String zone = "北京时间";
        try {
            java.util.TimeZone tz = java.util.TimeZone.getDefault();
            zone = tz.getDisplayName(tz.inDaylightTime(d), java.util.TimeZone.SHORT, Locale.CHINA);
        } catch (Throwable ignored) {}
        return "现在：" + f.format(d) + "（" + zone + "）";
    }

    private static String get(String url) {
        try {
            return Util.httpGet(url, null, 12000, 400000);
        } catch (Throwable t) {
            return null;
        }
    }

    private static double num(String json, String key) {
        if (json == null) return -1;
        Matcher m = Pattern.compile("\"" + key + "\"\\s*:\\s*(-?[0-9]+(?:\\.[0-9]+)?)").matcher(json);
        if (m.find()) {
            try { return Double.parseDouble(m.group(1)); } catch (Throwable t) { return -1; }
        }
        return -1;
    }

    private static String str(String json, String key) {
        if (json == null) return "";
        Matcher m = Pattern.compile("\"" + key + "\"\\s*:\\s*\"([^\"]*)\"").matcher(json);
        return m.find() ? m.group(1) : "";
    }

    private static String goldBlock(boolean silver) {
        String code = silver ? "XAG" : "XAU";
        String name = silver ? "白银" : "黄金";
        String g = get("https://api.gold-api.com/price/" + code);
        String fx = get("https://api.frankfurter.app/latest?from=USD&to=CNY");
        double usd = num(g, "price");
        double rate = -1;
        if (fx != null) {
            Matcher m = Pattern.compile("\"CNY\"\\s*:\\s*([0-9.]+)").matcher(fx);
            if (m.find()) {
                try { rate = Double.parseDouble(m.group(1)); } catch (Throwable ignored) {}
            }
        }
        if (!(usd > 0)) {
            return "国际" + name + "报价这一次没有取到，必须直接说“现在没查到实时报价”，不许给具体价格。";
        }
        StringBuilder s = new StringBuilder();
        s.append("国际现货").append(name).append("：").append(String.format(Locale.CHINA, "%.2f", usd)).append(" 美元/盎司");
        if (rate > 0) {
            double perGram = usd * rate / 31.1035;
            s.append("；美元兑人民币 ").append(String.format(Locale.CHINA, "%.4f", rate));
            s.append("；折合 ").append(String.format(Locale.CHINA, "%.1f", perGram)).append(" 元/克");
            s.append("（这是国际盘折算价，不是任何一家金店的零售价）");
        }
        s.append("。来源：gold-api.com 实时行情");
        if (rate > 0) s.append(" + 欧洲央行参考汇率（Frankfurter）");
        return s.toString() + "。";
    }

    private static String[] pickPair(String text) {
        // 代码写法：USDCNY / USD/CNY
        Matcher cm = Pattern.compile("([A-Za-z]{3})\\s*(?:/|兑|对|换|->)\\s*([A-Za-z]{3})").matcher(text);
        if (cm.find()) {
            String a = cm.group(1).toUpperCase(Locale.ROOT);
            String b = cm.group(2).toUpperCase(Locale.ROOT);
            if (!a.equals(b)) return new String[]{a, b};
        }
        Matcher m = Pattern.compile("(新加坡元|人民币|美元|美金|欧元|日元|英镑|港币|港元|澳元|加元|瑞郎|韩元|卢布|泰铢|新台币)"
                + "\\s*(?:兑|对|换|兑换|和)\\s*"
                + "(新加坡元|人民币|美元|美金|欧元|日元|英镑|港币|港元|澳元|加元|瑞郎|韩元|卢布|泰铢|新台币)").matcher(text);
        if (m.find()) {
            String a = codeOf(m.group(1));
            String b = codeOf(m.group(2));
            if (a != null && b != null && !a.equals(b)) return new String[]{a, b};
        }
        // “100 日元等于多少人民币”这种没有兑/对的说法，按出现顺序取前两个币种。
        List<String> found = new ArrayList<>();
        for (String[] row : CUR) {
            if (text.contains(row[0])) {
                String c = row[1];
                if (!found.contains(c)) found.add(c);
            }
        }
        if (found.size() >= 2) return new String[]{found.get(0), found.get(1)};
        return null;
    }

    private static String codeOf(String cn) {
        for (String[] row : CUR) if (row[0].equals(cn)) return row[1];
        return null;
    }

    private static String fxBlock(String text) {
        String[] pair = pickPair(text);
        String from = pair == null ? "USD" : pair[0];
        String to = pair == null ? "CNY" : pair[1];
        String json = get("https://api.frankfurter.app/latest?from=" + from + "&to=" + to);
        double rate = -1;
        double back = -1;
        if (json != null) {
            Matcher m = Pattern.compile("\"" + to + "\"\\s*:\\s*([0-9.]+)").matcher(json);
            if (m.find()) {
                try { rate = Double.parseDouble(m.group(1)); } catch (Throwable ignored) {}
            }
        }
        if (json != null) {
            Matcher m = Pattern.compile("\"" + from + "\"\\s*:\\s*([0-9.]+)").matcher(json);
            if (m.find()) {
                try { back = Double.parseDouble(m.group(1)); } catch (Throwable ignored) {}
            }
        }
        String date = str(json, "date");
        if (!(rate > 0)) {
            return "汇率这一次没有取到，必须直接说“现在没查到实时汇率”，不许给具体数字。";
        }
        StringBuilder s = new StringBuilder();
        s.append("1 ").append(from).append(" = ").append(String.format(Locale.CHINA, "%.4f", rate)).append(' ').append(to);
        if (back > 0) s.append("；反过来 1 ").append(to).append(" = ").append(String.format(Locale.CHINA, "%.6f", back)).append(' ').append(from);
        if (date.length() > 0) s.append("；该报价日期是 ").append(date).append("，不是今天实时成交价");
        s.append("。来源：欧洲央行参考汇率（Frankfurter），不是中国人民银行中间价。");
        return s.toString();
    }

    private static List<String> cityCandidates(String text) {
        String cleaned = text.replaceAll(WEATHER_NOISE, " ");
        List<String> parts = new ArrayList<>();
        for (String p : cleaned.split("[^\\u4e00-\\u9fa5]+")) {
            String t = p.trim();
            if (t.length() >= 2) parts.add(t);
        }
        List<String> out = new ArrayList<>();
        if (parts.isEmpty()) return out;
        String base = parts.get(0);
        if (base.length() > 8) base = base.substring(0, 8);
        out.add(base);
        for (int n = base.length() - 1; n >= 2; n--) {
            String s = base.substring(0, n);
            if (!out.contains(s)) out.add(s);
        }
        return out;
    }

    private static int dayOffset(String q) {
        if (q.contains("大后天")) return 3;
        if (q.contains("后天")) return 2;
        if (q.contains("明天") || q.contains("明早") || q.contains("明晚") || q.contains("明日")) return 1;
        return 0;
    }

    private static String weatherBlock(String q) {
        List<String> cands = cityCandidates(q);
        if (cands.isEmpty()) return "";
        String used = null;
        String body = null;
        for (String c : cands) {
            String en = null;
            for (String[] row : FOREIGN) if (row[0].equals(c)) en = row[1];
            String[] names = en == null ? new String[]{c} : new String[]{c, en};
            for (String name : names) {
                String geo;
                try {
                    geo = get("https://geocoding-api.open-meteo.com/v1/search?name="
                            + URLEncoder.encode(name, "UTF-8") + "&count=1&language=zh&format=json");
                } catch (Throwable t) {
                    geo = null;
                }
                double lat = num(geo, "latitude");
                double lon = num(geo, "longitude");
                if (lat == 0 && lon == 0) continue;
                if (lat == -1 && lon == -1) continue;
                String label = str(geo, "name");
                if (label.length() == 0) label = c;
                int days = Math.min(4, Math.max(1, dayOffset(q) + 1));
                String fc = get("https://api.open-meteo.com/v1/forecast?latitude=" + lat + "&longitude=" + lon
                        + "&current=temperature_2m,weather_code"
                        + "&daily=weather_code,temperature_2m_max,temperature_2m_min,precipitation_probability_max"
                        + "&timezone=auto&forecast_days=" + days);
                if (fc == null) continue;
                body = parseWeather(fc, label, dayOffset(q));
                if (body.length() > 0) { used = label; break; }
            }
            if (body != null && body.length() > 0) break;
        }
        if (body == null || body.length() == 0) {
            return "天气这一次没有取到（地名没认出来或者接口没回）。必须直接说“没查到这个地方的天气”，不许编气温。";
        }
        return body;
    }

    private static String parseWeather(String json, String label, int offset) {
        double temp = num(json, "temperature_2m");
        String[] times = arr(json, "time");
        String[] codes = arr(json, "weather_code");
        String[] maxs = arr(json, "temperature_2m_max");
        String[] mins = arr(json, "temperature_2m_min");
        String[] rains = arr(json, "precipitation_probability_max");
        String[] labels = {"今天", "明天", "后天", "大后天"};
        StringBuilder s = new StringBuilder();
        s.append(label).append("天气");
        if (temp > -1) s.append("：现在大约 ").append(Math.round(temp)).append(" 度");
        int n = Math.min(times.length, Math.min(maxs.length, mins.length));
        if (n == 0) return s.append("（没有拿到逐日预报，直接说没查到）。").toString();
        s.append('；');
        for (int i = 0; i < n; i++) {
            String day = i < labels.length ? labels[i] : times[i];
            String code = i < codes.length ? codes[i].trim() : "";
            String desc = weatherText(code);
            String mx = i < maxs.length ? fmt(maxs[i]) : "?";
            String mn = i < mins.length ? fmt(mins[i]) : "?";
            String rain = i < rains.length ? fmt(rains[i]) : "?";
            s.append(day).append('（').append(times[i].trim()).append("）").append(desc).append(' ')
                    .append(mn).append('~').append(mx).append(" 度，降水概率 ").append(rain).append("%；");
            if (i == offset) {
                // 用户问的就是这一天，标出来，模型不会拿今天的数据回答后天。
            }
        }
        s.append("来源：Open-Meteo，不是气象局官方预报；日期是该城市当地日期。");
        if (offset > 0 && n > offset) {
            s.append("用户问的是").append(labels[offset]).append("，请按这一天的数据回答。");
        }
        return s.toString();
    }

    private static String fmt(String v) {
        try {
            double d = Double.parseDouble(v.trim());
            return String.valueOf(Math.round(d));
        } catch (Throwable t) {
            return v == null || v.trim().length() == 0 ? "?" : v.trim();
        }
    }

    private static String weatherText(String code) {
        int c;
        try { c = (int) Double.parseDouble(code); } catch (Throwable t) { return "天气"; }
        switch (c) {
            case 0: return "晴";
            case 1: return "大部晴朗";
            case 2: return "多云";
            case 3: return "阴";
            case 45: case 48: return "有雾";
            case 51: case 53: case 55: return "毛毛雨";
            case 61: return "小雨";
            case 63: return "中雨";
            case 65: return "大雨";
            case 66: case 67: return "冻雨";
            case 71: return "小雪";
            case 73: return "中雪";
            case 75: return "大雪";
            case 77: return "米雪";
            case 80: case 81: return "阵雨";
            case 82: return "强阵雨";
            case 85: case 86: return "阵雪";
            case 95: return "雷雨";
            case 96: case 99: return "雷雨夹冰雹";
            default: return "天气";
        }
    }

    /** 取 JSON 里某个数组字段的全部值（元素只可能是数字或带引号的字符串）。 */
    private static String[] arr(String json, String key) {
        if (json == null) return new String[0];
        Matcher m = Pattern.compile("\"" + key + "\"\\s*:\\s*\\[([^\\]]*)\\]").matcher(json);
        if (!m.find()) return new String[0];
        String body = m.group(1).trim();
        if (body.length() == 0) return new String[0];
        String[] raw = body.split(",");
        String[] out = new String[raw.length];
        for (int i = 0; i < raw.length; i++) {
            out[i] = raw[i].trim().replace("\"", "");
        }
        return out;
    }
}
