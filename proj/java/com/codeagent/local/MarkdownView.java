package com.codeagent.local;

import android.content.ClipData;
import android.content.ClipboardManager;
import android.content.Context;
import android.graphics.Typeface;
import android.text.SpannableStringBuilder;
import android.text.Spanned;
import android.text.TextPaint;
import android.text.method.LinkMovementMethod;
import android.text.style.BackgroundColorSpan;
import android.text.style.ClickableSpan;
import android.text.style.ForegroundColorSpan;
import android.text.style.StyleSpan;
import android.text.style.TypefaceSpan;
import android.view.Gravity;
import android.view.View;
import android.widget.HorizontalScrollView;
import android.widget.LinearLayout;
import android.widget.TextView;
import android.widget.Toast;

import java.util.regex.Matcher;
import java.util.regex.Pattern;

/** 轻量 Markdown 渲染：段落、标题、列表、行内代码、粗体、链接、围栏代码块（带复制）。 */
public class MarkdownView extends LinearLayout {

    public interface LinkHandler {
        void onLink(String url);
    }

    private static final Pattern INLINE_LINK = Pattern.compile("\\[([^\\]]{1,80})\\]\\((https?://[^)\\s]{1,300})\\)");
    private static final Pattern BOLD = Pattern.compile("\\*\\*([^*]{1,200})\\*\\*");
    private static final Pattern CODE = Pattern.compile("`([^`\\n]{1,300})`");
    /** 有序列表：原来在逐行循环里 new 这个 Pattern，长回答几千行就要编译几千次。 */
    private static final Pattern ORDERED = Pattern.compile("^(\\d{1,2})[.)]\\s+(.*)$");
    /**
     * 「我跑过了」类说法的识别式。2026-12-31 实测：写文件权限关着时，回答正文写
     * 「好的，已运行 main_auto2.py 脚本。真实输出：1 2 3」，其实文件没落盘、代码没执行，
     * 那三行是从上一轮 history 抄来的。这一层负责把这种没有回执的「已运行」当场标出来。
     * 拆两条是为了不误伤：「运行结果」这种解释性说法不算，「已运行」必须同时点到具体脚本名才算。
     */
    private static final Pattern CLAIM_RAN = Pattern.compile("(已运行|已经运行|跑出来了|已执行)");
    private static final Pattern CLAIM_OUT = Pattern.compile("(真实输出|实际输出)");
    private static final Pattern CODE_FILE = Pattern.compile("[A-Za-z0-9_.-]+\\.(py|js|sh|mjs)");
    /**
     * 真回执的判据。不能用「⚙ 实际执行」这几个字本身当判据——2026-12-31 14:37 实测，
     * 模型会照着上一轮 history 原样复述一遍「⚙ 实际执行（不是模型猜的）」，字面完全一样。
     * 所以真回执由 Agent 带一个不可见哨兵 U+2063 打头，模型复制不到它。
     */
    private static final String RUN_SENTINEL = "\u2063";
    private static final String RUN_TAG = "[工具结果 · RUN";

    /**
     * 模型自己造的回执标记。2027-01-01 实测：让它写 note.txt 的那一轮，回答正文里冒出一整行
     * 「【工具结果 · RUN note.txt】」，下面还声明「已读取文件内容为：第 1 行…第 3 行…」——
     * 它压根没发过 RUN，那些行是编的。这类方括号标记只该由程序生成，正文里出现一律标出来。
     */
    private static final Pattern FAKE_TAG = Pattern.compile(
            "^【\\s*(工具结果[^】]*|附件[^】]*|语音转写[^】]*|检索结果[^】]*|知识库[^】]*)】");

    private LinkHandler linkHandler;

    public MarkdownView(Context c) {
        super(c);
        setOrientation(VERTICAL);
    }

    public void setLinkHandler(LinkHandler h) {
        linkHandler = h;
    }

    public void render(String md) {
        removeAllViews();
        if (md == null || md.trim().length() == 0) return;
        md = guardFakeTags(md);
        md = guardRunClaims(md);
        String[] lines = md.replace("\r", "").split("\n", -1);
        StringBuilder para = new StringBuilder();
        int i = 0;
        while (i < lines.length) {
            String line = lines[i];
            String trim = line.trim();
            if (trim.startsWith("```")) {
                flushPara(para);
                String lang = trim.length() > 3 ? trim.substring(3).trim() : "";
                StringBuilder code = new StringBuilder();
                i++;
                while (i < lines.length && !lines[i].trim().startsWith("```")) {
                    code.append(lines[i]).append("\n");
                    i++;
                }
                if (i < lines.length) i++;
                addCode(lang, code.toString());
                continue;
            }
            if (trim.length() == 0) {
                flushPara(para);
                i++;
                continue;
            }
            if (trim.startsWith("#")) {
                flushPara(para);
                addHeading(trim);
                i++;
                continue;
            }
            if (trim.startsWith("- ") || trim.startsWith("* ") || trim.startsWith("• ")) {
                flushPara(para);
                addBullet(trim.substring(2));
                i++;
                continue;
            }
            Matcher om = ORDERED.matcher(trim);
            if (om.matches()) {
                flushPara(para);
                addBullet(om.group(1) + ". " + om.group(2));
                i++;
                continue;
            }
            para.append(line).append("\n");
            i++;
        }
        flushPara(para);
    }

    private void flushPara(StringBuilder para) {
        String s = para.toString().trim();
        para.setLength(0);
        if (s.length() == 0) return;
        TextView tv = body();
        tv.setText(inline(s));
        tv.setMovementMethod(LinkMovementMethod.getInstance());
        addView(tv);
    }

    /**
     * 正文里出现程序专用的方括号标记（【工具结果 …】【附件：…】【语音转写：…】）时，
     * 把标记本身替换成一句明示，后面的文字照常显示——不让用户把它当成真回执。
     * 有真实哨兵（这轮程序真跑过）时整段不动。
     */
    private static String guardFakeTags(String md) {
        if (md.contains(RUN_SENTINEL)) return md;
        StringBuilder sb = new StringBuilder(md.length() + 128);
        boolean fence = false;
        for (String line : md.replace("\r", "").split("\n", -1)) {
            String t = line.trim();
            if (t.startsWith("```")) fence = !fence;
            if (fence) {
                sb.append(line).append('\n');
                continue;
            }
            Matcher m = FAKE_TAG.matcher(t);
            if (m.find()) {
                String rest = t.substring(m.end()).trim();
                sb.append("（⚠️ 这里的「").append(m.group(1).trim())
                        .append("」是模型自己写的标记，不是程序回执）");
                if (rest.length() > 0) sb.append(' ').append(rest);
                sb.append('\n');
                continue;
            }
            sb.append(line).append('\n');
        }
        return sb.toString();
    }

    /**
     * 没有「⚙ 实际执行」回执时，正文里任何「已运行 / 真实输出」都不可信：给那一行后面补一条明示。
     * 围栏代码块内部的文字不动（那是代码本身，不是话术）。有回执时整段不改，避免正常回答被糊上警告。
     */
    private static String guardRunClaims(String md) {
        if (md.contains(RUN_SENTINEL) || md.contains(RUN_TAG)) return md;
        String[] lines = md.replace("\r", "").split("\n", -1);
        StringBuilder sb = new StringBuilder(md.length() + 256);
        boolean fence = false;
        for (String line : lines) {
            String t = line.trim();
            if (t.startsWith("```")) fence = !fence;
            sb.append(line).append('\n');
            if (fence || t.length() == 0) continue;
            if (t.startsWith("⛔")) continue;
            boolean claim = CLAIM_OUT.matcher(t).find()
                    || (CLAIM_RAN.matcher(t).find() && CODE_FILE.matcher(t).find());
            if (claim) {
                sb.append("\n> ⚠️ 这一轮没有「⚙ 实际执行」回执，上面这句「已运行 / 真实输出」是模型自己写的，")
                        .append("不是本机跑出来的。\n");
            }
        }
        return sb.toString();
    }

    private TextView body() {
        TextView tv = new TextView(getContext());
        tv.setTextColor(getResources().getColor(R.color.text));
        tv.setTextSize(14.5f);
        tv.setLineSpacing(Util.dp(getContext(), 4), 1f);
        LinearLayout.LayoutParams lp = new LinearLayout.LayoutParams(
                LinearLayout.LayoutParams.MATCH_PARENT, LinearLayout.LayoutParams.WRAP_CONTENT);
        lp.bottomMargin = Util.dp(getContext(), 8);
        tv.setLayoutParams(lp);
        return tv;
    }

    private void addHeading(String line) {
        int level = 0;
        while (level < line.length() && line.charAt(level) == '#') level++;
        String text = line.substring(Math.min(level, line.length())).trim();
        TextView tv = new TextView(getContext());
        tv.setText(inline(text));
        tv.setTextColor(getResources().getColor(R.color.text));
        tv.setTypeface(Typeface.DEFAULT_BOLD);
        tv.setTextSize(level <= 1 ? 18f : (level == 2 ? 16.5f : 15.5f));
        LinearLayout.LayoutParams lp = new LinearLayout.LayoutParams(
                LinearLayout.LayoutParams.MATCH_PARENT, LinearLayout.LayoutParams.WRAP_CONTENT);
        lp.topMargin = Util.dp(getContext(), 6);
        lp.bottomMargin = Util.dp(getContext(), 6);
        tv.setLayoutParams(lp);
        addView(tv);
    }

    private void addBullet(String text) {
        LinearLayout row = new LinearLayout(getContext());
        row.setOrientation(HORIZONTAL);
        TextView dot = new TextView(getContext());
        dot.setText("•");
        dot.setTextColor(getResources().getColor(R.color.accent));
        dot.setTextSize(14f);
        dot.setPadding(0, 0, Util.dp(getContext(), 8), 0);
        row.addView(dot);
        TextView tv = new TextView(getContext());
        tv.setText(inline(text));
        tv.setTextColor(getResources().getColor(R.color.text));
        tv.setTextSize(14.5f);
        tv.setLineSpacing(Util.dp(getContext(), 3), 1f);
        tv.setMovementMethod(LinkMovementMethod.getInstance());
        row.addView(tv, new LinearLayout.LayoutParams(0,
                LinearLayout.LayoutParams.WRAP_CONTENT, 1f));
        LinearLayout.LayoutParams lp = new LinearLayout.LayoutParams(
                LinearLayout.LayoutParams.MATCH_PARENT, LinearLayout.LayoutParams.WRAP_CONTENT);
        lp.bottomMargin = Util.dp(getContext(), 4);
        lp.leftMargin = Util.dp(getContext(), 2);
        row.setLayoutParams(lp);
        addView(row);
    }

    private void addCode(String lang, final String code) {
        LinearLayout box = new LinearLayout(getContext());
        box.setOrientation(VERTICAL);
        box.setBackgroundColor(getResources().getColor(R.color.codeBg));
        int pad = Util.dp(getContext(), 10);
        box.setPadding(pad, Util.dp(getContext(), 6), pad, pad);

        // 产物代码块（```wav / ```audio）：只认工作区里真有的文件。
        // 小模型会自己拼一个文件名（体积、时长抄对了，名字却是编的），照它显示「已保存」
        // 等于跟着它一起撒谎 —— 用户拿这个名字去找文件只会找不到。
        if ("wav".equalsIgnoreCase(lang) || "audio".equalsIgnoreCase(lang)
                || "mp3".equalsIgnoreCase(lang) || "flac".equalsIgnoreCase(lang)) {
            String fn = audioNameIn(code);
            if (fn != null && !artifactExists(fn)) {
                TextView warn = new TextView(getContext());
                warn.setText("⚠️ 模型写的音频文件名在工作区里不存在：" + fn
                        + "\n真实产物在工作区文件列表里（本地音乐产物名以 music- 开头）。");
                warn.setTextColor(getResources().getColor(R.color.sub));
                warn.setTextSize(12f);
                warn.setPadding(pad, Util.dp(getContext(), 4), pad, Util.dp(getContext(), 6));
                box.addView(warn);
                LinearLayout.LayoutParams wlp = new LinearLayout.LayoutParams(
                        LinearLayout.LayoutParams.MATCH_PARENT, LinearLayout.LayoutParams.WRAP_CONTENT);
                wlp.topMargin = Util.dp(getContext(), 4);
                wlp.bottomMargin = Util.dp(getContext(), 10);
                box.setLayoutParams(wlp);
                addView(box);
                return;
            }
        }

        LinearLayout head = new LinearLayout(getContext());
        head.setOrientation(HORIZONTAL);
        head.setGravity(Gravity.CENTER_VERTICAL);
        TextView tag = new TextView(getContext());
        tag.setText(lang.length() == 0 ? "code" : lang);
        tag.setTextColor(getResources().getColor(R.color.sub));
        tag.setTextSize(11f);
        head.addView(tag, new LinearLayout.LayoutParams(0, LinearLayout.LayoutParams.WRAP_CONTENT, 1f));
        TextView copy = new TextView(getContext());
        copy.setText("复制");
        copy.setTextColor(getResources().getColor(R.color.accent));
        copy.setTextSize(11f);
        copy.setPadding(Util.dp(getContext(), 8), Util.dp(getContext(), 2),
                Util.dp(getContext(), 2), Util.dp(getContext(), 2));
        copy.setOnClickListener(new OnClickListener() {
            @Override
            public void onClick(View v) {
                try {
                    ClipboardManager cm = (ClipboardManager) getContext()
                            .getSystemService(Context.CLIPBOARD_SERVICE);
                    cm.setPrimaryClip(ClipData.newPlainText("code", code));
                    Toast.makeText(getContext(), "已复制 " + code.length() + " 字符", Toast.LENGTH_SHORT).show();
                } catch (Throwable ignored) {
                }
            }
        });
        head.addView(copy);
        box.addView(head);

        // 代码块不横向滚动，超出宽度就自动折行。
        // 以前用 HorizontalScrollView + setHorizontallyScrolling(true)：长行被推到屏幕外，
        // 用户看到的是一句话断在半截（"回答被截断"），而且没有任何提示可以左右滑。
        TextView tv = new TextView(getContext());
        tv.setText(code);
        tv.setTextColor(getResources().getColor(R.color.text));
        tv.setTypeface(Typeface.MONOSPACE);
        tv.setTextSize(12.5f);
        tv.setTextIsSelectable(true);
        tv.setHorizontallyScrolling(false);
        tv.setSingleLine(false);
        tv.setBreakStrategy(android.os.Build.VERSION.SDK_INT >= 23
                ? android.text.Layout.BREAK_STRATEGY_SIMPLE : 0);
        box.addView(tv);

        LinearLayout.LayoutParams lp = new LinearLayout.LayoutParams(
                LinearLayout.LayoutParams.MATCH_PARENT, LinearLayout.LayoutParams.WRAP_CONTENT);
        lp.topMargin = Util.dp(getContext(), 4);
        lp.bottomMargin = Util.dp(getContext(), 10);
        box.setLayoutParams(lp);
        addView(box);
    }

    /** 从产物卡片正文里抠出文件名（"xxx.wav (1.7 MB) - 已保存" → "xxx.wav"）。 */
    private static String audioNameIn(String code) {
        if (code == null) return null;
        String s = code.trim();
        String low = s.toLowerCase(java.util.Locale.US);
        for (String ext : new String[]{".wav", ".mp3", ".flac", ".ogg"}) {
            int i = low.indexOf(ext);
            if (i < 0) continue;
            int start = i;
            while (start > 0) {
                char ch = s.charAt(start - 1);
                if (ch == ' ' || ch == '\n' || ch == '\r' || ch == '\t'
                        || ch == '"' || ch == '`' || ch == '(' || ch == '（') break;
                start--;
            }
            int end = i + ext.length();
            if (end > start) return s.substring(start, end);
        }
        return null;
    }

    /** 这个文件名在 App 工作区里是否真的存在（会往下找几层，同名不同目录也算存在）。 */
    private static boolean artifactExists(String name) {
        try {
            Context c = App.ctx();
            if (c == null || name == null || name.length() == 0) return false;
            return findFile(new java.io.File(c.getFilesDir(), "workspace"), name, 0) != null;
        } catch (Throwable ignored) {
            return false;
        }
    }

    private static java.io.File findFile(java.io.File dir, String name, int depth) {
        if (dir == null || depth > 3) return null;
        java.io.File f = new java.io.File(dir, name);
        if (f.isFile() && f.length() > 0) return f;
        java.io.File[] fs = dir.listFiles();
        if (fs == null) return null;
        for (java.io.File sub : fs) {
            if (sub.isDirectory()) {
                java.io.File hit = findFile(sub, name, depth + 1);
                if (hit != null) return hit;
            }
        }
        return null;
    }

    public SpannableStringBuilder inline(String text) {
        final SpannableStringBuilder sb = new SpannableStringBuilder(text);
        try {
            // 一轮在「原始文本」上把三类样式全部匹配出来，记原始坐标，最后统一从后往前替换。
            // 以前是改一轮文本、再拿改过的文本匹配下一轮，坐标已经变了：
            // 粗体里套行内代码、链接文字带粗体时会互相错位，表现成样式跑到别的字上或整段丢样式。
            java.util.List<Object[]> found = new java.util.ArrayList<Object[]>();
            Matcher m = INLINE_LINK.matcher(text);
            while (m.find()) found.add(new Object[]{m.start(), m.end(), m.group(1), "link", m.group(2)});
            m = CODE.matcher(text);
            while (m.find()) found.add(new Object[]{m.start(), m.end(), m.group(1), "code", null});
            m = BOLD.matcher(text);
            while (m.find()) found.add(new Object[]{m.start(), m.end(), m.group(1), "bold", null});
            // 同一段文字只打一种样式，优先级 链接 > 行内代码 > 粗体；重叠的直接丢掉，
            // 保证按坐标替换时不会互相踩。
            java.util.List<Object[]> keep = new java.util.ArrayList<Object[]>();
            String[] order = {"link", "code", "bold"};
            for (String kind : order) {
                for (Object[] e : found) {
                    if (!kind.equals(e[3])) continue;
                    boolean clash = false;
                    for (Object[] k : keep) {
                        if (((Integer) e[0]).intValue() < ((Integer) k[1]).intValue()
                                && ((Integer) k[0]).intValue() < ((Integer) e[1]).intValue()) {
                            clash = true;
                            break;
                        }
                    }
                    if (!clash) keep.add(e);
                }
            }
            java.util.Collections.sort(keep, new java.util.Comparator<Object[]>() {
                public int compare(Object[] a, Object[] b) {
                    int x = ((Integer) a[0]).intValue();
                    int y = ((Integer) b[0]).intValue();
                    if (x != y) return y - x;
                    return ((Integer) b[1]).intValue() - ((Integer) a[1]).intValue();
                }
            });
            for (Object[] e : keep) {
                int s = ((Integer) e[0]).intValue();
                int en = ((Integer) e[1]).intValue();
                String label = (String) e[2];
                String kind = (String) e[3];
                sb.replace(s, en, label);
                int end = s + label.length();
                if ("code".equals(kind)) {
                    sb.setSpan(new TypefaceSpan("monospace"), s, end, Spanned.SPAN_EXCLUSIVE_EXCLUSIVE);
                    sb.setSpan(new BackgroundColorSpan(getResources().getColor(R.color.cardAlt)), s, end,
                            Spanned.SPAN_EXCLUSIVE_EXCLUSIVE);
                    sb.setSpan(new ForegroundColorSpan(getResources().getColor(R.color.accent)), s, end,
                            Spanned.SPAN_EXCLUSIVE_EXCLUSIVE);
                } else if ("bold".equals(kind)) {
                    sb.setSpan(new StyleSpan(Typeface.BOLD), s, end, Spanned.SPAN_EXCLUSIVE_EXCLUSIVE);
                } else {
                    final String url = (String) e[4];
                    ClickableSpan cs = new ClickableSpan() {
                        @Override
                        public void onClick(View widget) {
                            if (linkHandler != null) linkHandler.onLink(url);
                        }
                        @Override
                        public void updateDrawState(TextPaint ds) {
                            ds.setColor(0xFF6FB3FF);
                            ds.setUnderlineText(true);
                        }
                    };
                    sb.setSpan(cs, s, end, Spanned.SPAN_EXCLUSIVE_EXCLUSIVE);
                }
            }
        } catch (Throwable ignored) {
        }
        return sb;
    }
}