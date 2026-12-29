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

# ---------- 19. 流式刷屏节流 + 收尾用过滤后的正文 ----------
s = load('ChatView.java')
s = rep(s,
'''        String shown = visiblePart(text);
        streamView.setText(shown.length() == 0 ? "⏳ 模型正在工作…" : shown);
        scrollBottom();''',
'''        String shown = visiblePart(text);
        // 100 毫秒内不重复刷：以前每来一小段就把整篇重设一遍，
        // 长回答时界面线程被 setText 拖住，翻页和滚动都卡。增量攒够 400 字也立刻刷，避免看起来卡住。
        long now = System.currentTimeMillis();
        if (now - lastStreamUi < 100 && shown.length() - lastStreamText.length() < 400) return;
        lastStreamText = shown;
        lastStreamUi = now;
        streamView.setText(shown.length() == 0 ? "⏳ 模型正在工作…" : shown);
        scrollBottom();''', 'stream-throttle')
s = rep(s,
'''        String t = full == null ? "" : full.trim();
        if (t.length() == 0) return;''',
'''        // 收尾必须走同一套过滤：以前这里直接用原始全文渲染，
        // 万一思考块没在最末尾被剥掉，思考内容就会原样显示出来。
        String t = visiblePart(full == null ? "" : full).trim();
        if (t.length() == 0) return;''', 'stream-finish')
save('ChatView.java', s)
print('done-part5a')
