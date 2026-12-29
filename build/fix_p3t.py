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

s = load('SettingsModelMgrPage.java')
s = rep(s,
'''                                public void onClick(android.content.DialogInterface d, int w) {
                                    unbind(f.getAbsolutePath());
                                    if (!f.delete()) {
                                        Toast.makeText(ctx, "删除失败（文件被占用？先卸载模型）", Toast.LENGTH_LONG).show();
                                    }
                                    rebuildModelList();
                                }''',
'''                                public void onClick(android.content.DialogInterface d, int w) {
                                    // 先删文件、删成功再解绑：以前是先解绑再删，
                                    // 文件被占用删不掉时，模型还在、配置却已经被清空，
                                    // 用户重启后看到「模型没了」却还能在目录里找到它。
                                    if (!f.delete()) {
                                        Toast.makeText(ctx, "删除失败（文件被占用？先卸载模型）", Toast.LENGTH_LONG).show();
                                    } else {
                                        unbind(f.getAbsolutePath());
                                    }
                                    rebuildModelList();
                                }''', 'delete-order')
save('SettingsModelMgrPage.java', s)
print('done-part21')
