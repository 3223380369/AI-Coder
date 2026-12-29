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

# ---------- 63. 保存知识库设置时别在主线程读记忆文件 ----------
s = load('SettingsKbPage.java')
s = rep(s,
'''        if (memShortCapEt != null) prefs.setI("mem_short_cap", SettingRule.in(raw(memShortCapEt), 120, 0, 100000));
        if (memInfo != null) memInfo.setText(Memory.summary(ctx));
    }''',
'''        if (memShortCapEt != null) prefs.setI("mem_short_cap", SettingRule.in(raw(memShortCapEt), 120, 0, 100000));
        if (memInfo != null) {
            // 摘要要读长期 + 短期两份记忆文件。放在保存路径上会卡输入响应，挪到后台再回填。
            final TextView tv = memInfo;
            new Thread(new Runnable() {
                @Override
                public void run() {
                    final String s = Memory.summary(ctx);
                    tv.post(new Runnable() {
                        @Override
                        public void run() {
                            tv.setText(s);
                        }
                    });
                }
            }).start();
        }
    }''', 'kb-save-async')
save('SettingsKbPage.java', s)

# ---------- 64. 账本内容没变就别重写文件、别扫目录 ----------
s = load('Ledger.java')
s = rep(s,
'''    private void save() {
        try {
            JSONObject o = new JSONObject();''',
'''    /** 上次写盘的内容。内容没变就不写，省掉每次打开页面都全量重写 JSON + 扫目录。 */
    private String lastSaved = "";

    private void save() {
        try {
            JSONObject o = new JSONObject();''', 'ledger-field')
s = rep(s,
'''            o.put("hosts", hosts);
            dir().mkdirs();
            writeText(file, o.toString());
            prune();''',
'''            o.put("hosts", hosts);
            String json = o.toString();
            if (json.equals(lastSaved)) return;
            dir().mkdirs();
            writeText(file, json);
            lastSaved = json;
            prune();''', 'ledger-skip')
save('Ledger.java', s)
print('done-part20')
