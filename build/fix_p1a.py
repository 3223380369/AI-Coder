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

# ---------- 9. C 代码块要真的编译，不能去编译磁盘上的同名文件 ----------
s = load('CodeRunner.java')
s = rep(s,
'''        if (ext.equals("c")) {
            return runC(name);
        }''',
'''        if (ext.equals("c")) {
            // 代码块优先真的落地成文件再编译。以前 inline 的 C 代码被整个丢掉，
            // 结果去编译工作区里一个不存在的同名文件，等于「贴代码让它跑 C」永远失败。
            String cTarget = name;
            if (inline) {
                File tf = ws.resolve("_run_inline.c");
                if (tf == null || !Util.writeText(tf, code)) {
                    Result rc = new Result();
                    rc.ok = false;
                    rc.output = "（这段 C 代码写不进工作区，没法编译）";
                    return rc;
                }
                cTarget = "_run_inline.c";
            }
            return runC(cTarget);
        }''', 'crunner-c')
# ---------- 10. JS 代码块别去跑磁盘上的旧文件 ----------
s = rep(s,
'''            // 先试真正的 Node：能跑 require/fs/fetch，比内置 Rhino 强得多。
            // 沙箱里没有 node 时就按需装一次（走 rootfs 里的 Alpine 镜像，不用用户动手）。
            Result node = runNode(name);
            if (node != null) return node;
            Result rh = runJs(code, name.length() == 0 ? "snippet.js" : name);''',
'''            // 先试真正的 Node：能跑 require/fs/fetch，比内置 Rhino 强得多。
            // 沙箱里没有 node 时就按需装一次（走 rootfs 里的 Alpine 镜像，不用用户动手）。
            // 代码块必须先落地：以前 inline 时仍按文件名去跑 Node，等于执行磁盘上的旧文件，
            // 用户贴了新代码却看到旧结果。
            String jsTarget = name.length() == 0 ? "snippet.js" : name;
            if (inline) {
                File tf = ws.resolve("_run_inline.js");
                if (tf != null && Util.writeText(tf, code)) jsTarget = "_run_inline.js";
            }
            Result node = runNode(jsTarget);
            if (node != null) return node;
            Result rh = runJs(code, jsTarget);''', 'crunner-js')
# ---------- 11. 子进程超时强制终止，别只发软信号 ----------
s = rep(s,
'''            if (!finished) {
                p.destroy();''',
'''            if (!finished) {
                // 先礼后兵：普通终止对 proot 拉起的子进程树无效，超时就强制杀掉。
                p.destroy();
                p.destroyForcibly();''', 'crunner-kill')
save('CodeRunner.java', s)

# ---------- 12. 代码页别把长文件砍成前 2600 字还不说 ----------
s = load('EditorView.java')
s = rep(s,
'''        String body = editor.getText().toString();
        String prompt = prefix + "文件：" + current + "\\n```" + langOf(current) + "\\n"
                + Util.truncate(body, 2600) + "\\n```";''',
'''        String body = editor.getText().toString();
        // 以前只发前 2600 字，超出的静默丢掉，用户以为 AI 看了整个文件。
        // 现在放到 12000 字，并在真的截断时明说截了多少。
        String sent = body.length() > 12000 ? body.substring(0, 12000) : body;
        String note = body.length() > 12000
                ? "\\n\\n（注意：这个文件共 " + body.length() + " 字，这里只附了前 12000 字，后面部分没有发给你；"
                  + "需要看完整内容请用 READ 自己读一次。）" : "";
        String prompt = prefix + "文件：" + current + "\\n```" + langOf(current) + "\\n"
                + sent + "\\n```" + note;''', 'editor-trunc')
save('EditorView.java', s)

# ---------- 13. 本地出图超时强制终止 ----------
s = load('ImageLocal.java')
s = rep(s,
'''                if (!done) {
                    proc.destroy();''',
'''                if (!done) {
                    // 扩散引擎收到普通终止信号常常不退出，会留一个跑满 CPU 的进程。
                    proc.destroy();
                    proc.destroyForcibly();''', 'img-kill')
s = rep(s,
'''        long seed = new Random().nextInt(2000000000);''',
'''        // 种子：设置里填了就用它（同提示词可复现），填 -1 或留空才随机。
        // 以前完全忽略设置、每次自己随机，和「同设置同结果」的承诺不符。
        int seedCfg = p.i("image_local_seed", -1);
        long seed = seedCfg >= 0 ? seedCfg : new Random().nextInt(2000000000);''', 'img-seed')
save('ImageLocal.java', s)

print('done-part3a')
