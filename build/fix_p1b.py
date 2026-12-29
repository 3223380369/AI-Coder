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

# ---------- 14. Markdown 行内样式改成一轮定坐标，消除重叠错位 ----------
s = load('MarkdownView.java')
head = '    public SpannableStringBuilder inline(String text) {'
i = s.index(head)
j = s.rindex('}')
new_method = '''    public SpannableStringBuilder inline(String text) {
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
'''
s = s[:i] + new_method + s[j:]
print('OK  [md-inline]')
save('MarkdownView.java', s)

# ---------- 15. 知识库检索别在界面线程跑 ----------
s = load('SettingsKbPage.java')
s = rep(s,
'''                String q = qt.getText().toString().trim();''',
'''                final String q = qt.getText().toString().trim();''', 'kb-final')
s = rep(s,
'''                int k = prefs.i("kb_top", 4);
                if (k <= 0) k = 8;
                List<KnowledgeBase.Chunk> hits = KnowledgeBase.search(ctx, q, k, 0);
                if (hits == null || hits.isEmpty()) {
                    out.setText("没命中。知识库可能还是空的，先导入文档再重建索引。");
                    return;
                }
                out.setText("命中 " + hits.size() + " 段：\\n\\n" + KnowledgeBase.block(hits));''',
'''                int k = prefs.i("kb_top", 4);
                if (k <= 0) k = 8;
                final int kk = k;
                // 向量检索第一次要现场加载几百兆模型，放界面线程会直接冻住、甚至被判「无响应」。
                out.setText("正在检索…（首次要加载向量模型，可能要几秒）");
                new Thread(new Runnable() {
                    public void run() {
                        String result;
                        try {
                            List<KnowledgeBase.Chunk> hits = KnowledgeBase.search(ctx, q, kk, 0);
                            result = (hits == null || hits.isEmpty())
                                    ? "没命中。知识库可能还是空的，先导入文档再重建索引。"
                                    : ("命中 " + hits.size() + " 段：\\n\\n" + KnowledgeBase.block(hits));
                        } catch (Throwable t) {
                            result = "检索出错：" + t;
                        }
                        final String rr = result;
                        out.post(new Runnable() {
                            public void run() {
                                out.setText(rr);
                            }
                        });
                    }
                }, "kb-query").start();''', 'kb-bg')
save('SettingsKbPage.java', s)

# ---------- 16. 出图种子放进设置页 ----------
s = load('SettingsImagePage.java')
s = rep(s,
'''    private EditText imageLocalNegativeEt;''',
'''    private EditText imageLocalNegativeEt;
    private EditText imageLocalSeedEt;''', 'img-seed-field')
s = rep(s,
'''        if (imageLocalNegativeEt != null) prefs.setStr("image_local_negative", imageLocalNegativeEt.getText().toString());''',
'''        if (imageLocalNegativeEt != null) prefs.setStr("image_local_negative", imageLocalNegativeEt.getText().toString());
        if (imageLocalSeedEt != null) prefs.setI("image_local_seed", SettingRule.in(raw(imageLocalSeedEt), -1, -1, Integer.MAX_VALUE));''', 'img-seed-save')
s = rep(s,
'''        imageLocalTimeoutEt = ui.fieldGroup(body, "单张超时秒数（0＝不限，按机器慢慢跑）",''',
'''        imageLocalSeedEt = ui.fieldGroup(body, "种子（同提示词 + 同种子 = 同一张图；-1 每次随机）",
                String.valueOf(prefs.i("image_local_seed", -1)),
                InputType.TYPE_CLASS_NUMBER | InputType.TYPE_NUMBER_FLAG_SIGNED);
        imageLocalTimeoutEt = ui.fieldGroup(body, "单张超时秒数（0＝不限，按机器慢慢跑）",''', 'img-seed-ui')
save('SettingsImagePage.java', s)

print('done-part3b')
