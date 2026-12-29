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

# ---------- 1. 崩溃日志和日志页读同一个文件 ----------
s = load('MainActivity.java')
s = rep(s,
'''                    File dir = getExternalFilesDir(null);
                    if (dir == null) dir = getFilesDir();
                    File f = new File(dir, "crash.txt");''',
'''                    // 必须和「日志与自检」页读的是同一个文件：那边读 files/crash.txt，
                    // 以前这里写到外置私有目录（Android/data/...），两边对不上，崩溃了点进去是空的。
                    File dir = getFilesDir();
                    File f = new File(dir, "crash.txt");''', 'crash-path')
save('MainActivity.java', s)

# ---------- 2. 装 Node 按钮传对验证用的命令名 ----------
s = load('SettingsEnvPage.java')
s = rep(s,
'''    private void installEnv(final TextView view, final String pkgs) {''',
'''    private void installEnv(final TextView view, final String pkgs, final String probe) {''', 'env-install-sig')
s = rep(s,
'''                    boolean ok = sb.install(pkgs);''',
'''                    // 装完要验证的命令名和包名常常不一样：nodejs 包装完叫 node。
                    // 以前只传包名去 command -v（nodejs），必然找不到，于是被判半装、卸载重装再来一遍，最后报失败。
                    boolean ok = sb.install(pkgs, probe);''', 'env-install-call')
s = rep(s, 'installEnv(envView, "nodejs");', 'installEnv(envView, "nodejs", "node");', 'env-node')
s = rep(s, 'installEnv(envView, "gcc musl-dev");', 'installEnv(envView, "gcc musl-dev", "gcc");', 'env-gcc')
save('SettingsEnvPage.java', s)

# ---------- 3. 环境自检别拿 tail 的退出码当 apk 的 ----------
s = load('SelfTest.java')
s = rep(s,
'''        String[] b = sbx.exec("cat /etc/resolv.conf; echo ---; cat /etc/apk/repositories; echo ---; "
                + "apk update 2>&1 | tail -8; echo UPDATE_EXIT=$?", 90000);''',
'''        // 不能写成 "apk update | tail -8; echo UPDATE_EXIT=$?"：$? 取的是管道最后一个命令（tail）的
        // 退出码，恒为 0，断网也会显示「源 ✓」。先把真实退出码记下来，再取日志尾部。
        String[] b = sbx.exec("cat /etc/resolv.conf; echo ---; cat /etc/apk/repositories; echo ---; "
                + "apk update > /tmp/upd.log 2>&1; echo UPDATE_EXIT=$?; tail -8 /tmp/upd.log", 90000);''', 'selftest-update')
save('SelfTest.java', s)

print('done-part1')
