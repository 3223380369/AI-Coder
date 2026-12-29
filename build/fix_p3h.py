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

# ---------- 41. 脚本超时不许另设 60 秒死上限 ----------
s = load('CodeRunner.java')
s = rep(s,
'''        final long deadline = System.currentTimeMillis() + Math.min(timeoutMs, 60000);''',
'''        // 以前这里还压了一道 60 秒死上限，用户在设置里填的更长也白填。
        // 超时该由设置决定，这里就用传进来的值。
        final long deadline = System.currentTimeMillis() + timeoutMs;''', 'coderunner-deadline')
save('CodeRunner.java', s)

# ---------- 42. 抽帧上限不再卡 24 ----------
s = load('SettingsSubPage.java')
s = rep(s,
'''        if (vidFramesEt != null) prefs.setI("vid_frames", SettingRule.in(raw(vidFramesEt), 0, 0, 24));''',
'''        // 上限交给用户：0 表示按「视频时长 + 可用内存」自动定，填多少就真抽多少帧。
        if (vidFramesEt != null) prefs.setI("vid_frames", SettingRule.in(raw(vidFramesEt), 0, 0, Integer.MAX_VALUE));''', 'vid-frames')
save('SettingsSubPage.java', s)

# ---------- 43. 录音时长不再卡 10 分钟 ----------
s = load('Recorder.java')
s = rep(s,
'''        maxSeconds = Math.max(5, Math.min(600, maxSec));''',
'''        // 以前压死在 600 秒（10 分钟），长会议根本录不下来。现在由调用方/设置给。
        maxSeconds = Math.max(5, maxSec);''', 'recorder-max')
save('Recorder.java', s)

# ---------- 44. 去重统计别在主线程读整份日志 ----------
s = load('SettingsLogPage.java')
s = rep(s,
'''        TextView dedupStat = ui.hint(dedupStatLine());''',
'''        // 这行字要读整份去重日志逐行数，放主线程遇到几十 MB 的老日志会把设置页卡住。
        final TextView dedupStat = ui.hint("去重记录：统计中…");
        new Thread(new Runnable() {
            @Override
            public void run() {
                final String txt = dedupStatLine();
                dedupStat.post(new Runnable() {
                    @Override
                    public void run() {
                        dedupStat.setText(txt);
                    }
                });
            }
        }).start();''', 'logpage-dedup-async')
save('SettingsLogPage.java', s)
print('done-part12')
