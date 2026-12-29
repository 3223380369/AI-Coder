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

# ---------- 4. 出图测试无论成败都要复位，别让按钮永久失灵 ----------
s = load('SettingsImagePage.java')
s = rep(s,
'''                Workspace w = new Workspace(ctx);
                final ImageGen.Result r = ImageGen.generate(w, p, "a small red apple on a white desk, soft light");
                imageTestOut.post(new Runnable() {
                    @Override
                    public void run() {
                        imageTestBusy = false;
                        if (r.ok) {''',
'''                ImageGen.Result res = null;
                String err = null;
                try {
                    Workspace w = new Workspace(ctx);
                    res = ImageGen.generate(w, p, "a small red apple on a white desk, soft light");
                } catch (Throwable t) {
                    err = "出图过程出了异常：" + t;
                }
                final ImageGen.Result r = res;
                final String e2 = err;
                imageTestOut.post(new Runnable() {
                    @Override
                    public void run() {
                        // 不管成功、失败还是抛异常，这里都必须把闸门打开。
                        // 以前异常路径不复位，这一页的「生成测试图」会永久失灵，只能重启应用。
                        imageTestBusy = false;
                        if (e2 != null) {
                            imageTestOut.setText(e2);
                            return;
                        }
                        if (r != null && r.ok) {''', 'img-busy')
# 出图开关只认一个键
s = rep(s,
'''        if (writeToolCb != null) prefs.setB(Prefs.K_TOOL_WRITE, writeToolCb.isChecked());''',
'''        if (writeToolCb != null) prefs.setB(Prefs.K_ALLOW_WRITE, writeToolCb.isChecked());''', 'img-writekey')
s = rep(s,
'''        writeToolCb = ui.check("允许 AI 动文件（写、改、移动、删除、生成图片）", prefs.toolWriteOn());''',
'''        writeToolCb = ui.check("允许 AI 动文件（写、改、移动、删除、生成图片）", prefs.allowWrite());''', 'img-writebind')
save('SettingsImagePage.java', s)

# ---------- 5. 写文件权限只留一个真实开关 ----------
s = load('Prefs.java')
s = rep(s,
'''    public boolean toolWriteOn() {
        return b(K_TOOL_WRITE, true);
    }''',
'''    /**
     * 写文件权限只有一个真实开关（allow_write）。
     * 以前这里是独立的 tool_write_on，界面上是两处勾选框，必须两个都开才能写，
     * 用户完全没有线索、也查不出为什么写不进去。现在统一到 allow_write。
     */
    public boolean toolWriteOn() {
        return allowWrite();
    }''', 'prefs-write')
save('Prefs.java', s)

# ---------- 6. 换主模型不许偷偷压上下文 ----------
s = load('SettingsModelMgrPage.java')
s = rep(s,
'''                    int curCtx = prefs.i(Prefs.K_CTX, Prefs.DEF_CTX);
                    long mb = f.length() / (1024 * 1024);
                    if (mb >= 3000 && curCtx > 8192) {
                        prefs.setI(Prefs.K_CTX, 8192);
                        Toast.makeText(ctx, "已把上下文压到 8192（" + mb + "MB 的模型留出 KV 空间）", Toast.LENGTH_LONG).show();
                    } else {
                        Toast.makeText(ctx, "已设为主模型：" + f.getName(), Toast.LENGTH_SHORT).show();
                    }''',
'''                    long mb = f.length() / (1024 * 1024);
                    int curCtx = prefs.i(Prefs.K_CTX, Prefs.DEF_CTX);
                    if (mb >= 3000 && curCtx > 8192) {
                        // 上下文多大由用户自己决定，这里只提醒、不改。以前会直接压到 8192，
                        // 用户明确要求「性能不设限、参数由我定」，代码不该替人做决定。
                        Toast.makeText(ctx, "已设为主模型：" + f.getName() + "（" + mb + "MB）。"
                                + "这个体积配 " + curCtx + " 上下文可能吃紧，要调的话去「模型与推理」自己改。",
                                Toast.LENGTH_LONG).show();
                    } else {
                        Toast.makeText(ctx, "已设为主模型：" + f.getName(), Toast.LENGTH_SHORT).show();
                    }''', 'modelmgr-ctx')
save('SettingsModelMgrPage.java', s)

# ---------- 7. 一键清空真的清干净 ----------
s = load('DataOps.java')
s = rep(s,
'''        clearLogs();
        clearWorkspace();
        host.editor().refreshFilesOnly();
        host.chat().note("🧹 已清空历史信息：全部对话会话、回收站副本、日志、工作区（模型与设置保留）");''',
'''        clearLogs();
        clearWorkspace();
        // 通知摘要、三层记忆、知识库索引同样属于「历史信息」，而且是隐私最敏感的三样。
        // 以前一键清空漏了它们：用户以为清干净了，其实通知内容和记忆还留在盘上。
        try {
            new File(host.filesDir(), "notify.txt").delete();
        } catch (Throwable ignored) {
        }
        try {
            android.content.Context ac = App.ctx();
            if (ac != null) {
                Memory.clear(ac, Memory.KIND_LONG);
                Memory.clear(ac, Memory.KIND_SHORT);
            }
        } catch (Throwable ignored) {
        }
        try {
            new File(host.filesDir(), "kb.bin").delete();
            new File(host.filesDir(), "kb_meta.txt").delete();
        } catch (Throwable ignored) {
        }
        host.editor().refreshFilesOnly();
        host.chat().note("🧹 已清空：全部对话会话与回收站副本、各类日志、工作区文件、通知摘要、三层记忆、知识库索引（模型与设置保留）");''', 'dataops-reset')
save('DataOps.java', s)

# ---------- 8. 清理页文案说实话 ----------
s = load('SettingsCleanPage.java')
s = rep(s,
'''                confirm("清空全部历史信息？",
                        "对话记录（chat.json）、五路日志、研究证据、工作区里的代码文件都会被删除；\\n"
                                + "模型文件（gguf / whisper）和所有设置保留。此操作不可撤销。",''',
'''                confirm("清空全部历史信息？",
                        "会被删除：全部对话会话与回收站副本、各类日志、研究证据、工作区里的代码文件、\\n"
                                + "通知摘要、三层记忆（长期 / 短期）、知识库索引。\\n"
                                + "会保留：模型文件（gguf / whisper / 投影器）和所有设置项。此操作不可撤销。",''', 'clean-text')
save('SettingsCleanPage.java', s)

print('done-part2')
