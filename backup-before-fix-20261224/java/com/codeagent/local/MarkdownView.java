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

        HorizontalScrollView hs = new HorizontalScrollView(getContext());
        hs.setHorizontalScrollBarEnabled(false);
        TextView tv = new TextView(getContext());
        tv.setText(code);
        tv.setTextColor(getResources().getColor(R.color.text));
        tv.setTypeface(Typeface.MONOSPACE);
        tv.setTextSize(12.5f);
        tv.setTextIsSelectable(true);
        tv.setHorizontallyScrolling(true);
        hs.addView(tv);
        box.addView(hs);

        LinearLayout.LayoutParams lp = new LinearLayout.LayoutParams(
                LinearLayout.LayoutParams.MATCH_PARENT, LinearLayout.LayoutParams.WRAP_CONTENT);
        lp.topMargin = Util.dp(getContext(), 4);
        lp.bottomMargin = Util.dp(getContext(), 10);
        box.setLayoutParams(lp);
        addView(box);
    }

    public SpannableStringBuilder inline(String text) {
        SpannableStringBuilder sb = new SpannableStringBuilder(text);
        try {
            Matcher m = CODE.matcher(sb);
            java.util.ArrayList<int[]> spans = new java.util.ArrayList<>();
            java.util.ArrayList<String> vals = new java.util.ArrayList<>();
            while (m.find()) {
                spans.add(new int[]{m.start(), m.end()});
                vals.add(m.group(1));
            }
            for (int i = spans.size() - 1; i >= 0; i--) {
                int[] sp = spans.get(i);
                sb.replace(sp[0], sp[1], vals.get(i));
                int s = sp[0];
                int e = s + vals.get(i).length();
                sb.setSpan(new TypefaceSpan("monospace"), s, e, Spanned.SPAN_EXCLUSIVE_EXCLUSIVE);
                sb.setSpan(new BackgroundColorSpan(getResources().getColor(R.color.cardAlt)), s, e,
                        Spanned.SPAN_EXCLUSIVE_EXCLUSIVE);
                sb.setSpan(new ForegroundColorSpan(getResources().getColor(R.color.accent)), s, e,
                        Spanned.SPAN_EXCLUSIVE_EXCLUSIVE);
            }
            m = BOLD.matcher(sb);
            java.util.ArrayList<int[]> bs = new java.util.ArrayList<>();
            java.util.ArrayList<String> bv = new java.util.ArrayList<>();
            while (m.find()) {
                bs.add(new int[]{m.start(), m.end()});
                bv.add(m.group(1));
            }
            for (int i = bs.size() - 1; i >= 0; i--) {
                int[] sp = bs.get(i);
                sb.replace(sp[0], sp[1], bv.get(i));
                sb.setSpan(new StyleSpan(Typeface.BOLD), sp[0], sp[0] + bv.get(i).length(),
                        Spanned.SPAN_EXCLUSIVE_EXCLUSIVE);
            }
            m = INLINE_LINK.matcher(sb);
            java.util.ArrayList<int[]> ls = new java.util.ArrayList<>();
            java.util.ArrayList<String[]> lv = new java.util.ArrayList<>();
            while (m.find()) {
                ls.add(new int[]{m.start(), m.end()});
                lv.add(new String[]{m.group(1), m.group(2)});
            }
            for (int i = ls.size() - 1; i >= 0; i--) {
                int[] sp = ls.get(i);
                String label = lv.get(i)[0];
                final String url = lv.get(i)[1];
                sb.replace(sp[0], sp[1], label);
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
                sb.setSpan(cs, sp[0], sp[0] + label.length(), Spanned.SPAN_EXCLUSIVE_EXCLUSIVE);
            }
        } catch (Throwable ignored) {
        }
        return sb;
    }
}