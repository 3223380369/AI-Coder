# -*- coding: utf-8 -*-
import io, sys, os
BASE = r'D:\codeagent\proj\java\com\codeagent\local'
p = os.path.join(BASE, 'SettingsModelMgrPage.java')
with io.open(p, 'r', encoding='utf-8') as f:
    s = f.read()
def rep(s, old, new, tag):
    c = s.count(old)
    if c != 1:
        print('FAIL[%s] count=%d' % (tag, c)); sys.exit(1)
    print('OK  [%s]' % tag)
    return s.replace(old, new)
s = rep(s, 'if (files.size() > 100) {', 'if (files.size() > 500) {', 'cap-cond')
s = rep(s, 'files.subList(0, 100)', 'files.subList(0, 500)', 'cap-sub')
s = rep(s,
 '// 目录异常大时也不至于把界面拖死：先按体积全量排序，再只留最大的前 100 个。',
 '// 目录异常大时也不至于把界面拖死：先按体积全量排序，再留最大的前 500 个。\n                // 以前只留 100 个，第 101 个之后的模型在界面上看不到、也就删不掉。', 'cap-note')
with io.open(p, 'w', encoding='utf-8', newline='') as f:
    f.write(s)
print('done')
