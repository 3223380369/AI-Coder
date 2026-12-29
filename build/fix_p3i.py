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

# ---------- 45. 环境页存储占用别在主线程递归扫盘 ----------
s = load('SettingsEnvPage.java')
s = rep(s,
'''        TextView store = ui.hint("统计中…");
        body.addView(store);
        store.setText(SettingsCleanPage.storeLine(ctx));''',
'''        final TextView store = ui.hint("统计中…");
        body.addView(store);
        // 这个统计要递归几十 GB 的模型和工作区。放在主线程建界面的路径上，
        // 模型一多就会白屏半天。改到后台算完再回填。
        new Thread(new Runnable() {
            @Override
            public void run() {
                final String txt = SettingsCleanPage.storeLine(ctx);
                store.post(new Runnable() {
                    @Override
                    public void run() {
                        store.setText(txt);
                    }
                });
            }
        }).start();''', 'envpage-store-async')
save('SettingsEnvPage.java', s)

# ---------- 46. 每日早报只在动过相关设置时才重排闹钟 ----------
s = load('SettingsAudioPage.java')
s = rep(s,
'''        if (briefOnCb != null) prefs.setB(WidgetBrief.K_ON, briefOnCb.isChecked());
        if (briefHourEt != null) prefs.setI(WidgetBrief.K_HOUR, SettingRule.in(raw(briefHourEt), 7, 0, 23));
        if (briefMinEt != null) prefs.setI(WidgetBrief.K_MIN, SettingRule.in(raw(briefMinEt), 30, 0, 59));
        if (briefTopicEt != null) prefs.setStr(WidgetBrief.K_TOPIC, briefTopicEt.getText().toString().trim());
        WidgetBrief.schedule(ctx);''',
'''        boolean briefTouched = false;
        if (briefOnCb != null) {
            prefs.setB(WidgetBrief.K_ON, briefOnCb.isChecked());
            briefTouched = true;
        }
        if (briefHourEt != null) {
            prefs.setI(WidgetBrief.K_HOUR, SettingRule.in(raw(briefHourEt), 7, 0, 23));
            briefTouched = true;
        }
        if (briefMinEt != null) {
            prefs.setI(WidgetBrief.K_MIN, SettingRule.in(raw(briefMinEt), 30, 0, 59));
            briefTouched = true;
        }
        if (briefTopicEt != null) {
            prefs.setStr(WidgetBrief.K_TOPIC, briefTopicEt.getText().toString().trim());
            briefTouched = true;
        }
        // 以前是无条件重排：改个音量、改个转写开关都会把早报闹钟重设一遍。
        if (briefTouched) WidgetBrief.schedule(ctx);''', 'brief-touch')
save('SettingsAudioPage.java', s)

# ---------- 47. 模型管理页：注释挂错地方 + 列表只到前 100 个 ----------
s = load('SettingsModelMgrPage.java')
s = rep(s,
'''    /** 删除前把引用这个文件的所有配置清掉，避免启动时加载一个不存在的路径。 */
    private java.io.File firstMmproj() {''',
'''    /** 找同目录下第一个 mmproj 视觉投影文件（给视觉能力当搭档用）。 */
    private java.io.File firstMmproj() {''', 'mmproj-comment')
s = rep(s,
'''        if (files.size() > 100) {
            files = new java.util.ArrayList<File>(files.subList(0, 100));''',
'''        // 不再只留前 100 个：第 101 个之后的模型以前在界面上根本看不到，也就删不掉。
        // 列表本身是懒加载的，条数多不影响流畅度。
        if (files.size() > 500) {
            files = new java.util.ArrayList<File>(files.subList(0, 500));''', 'modellist-cap')
save('SettingsModelMgrPage.java', s)
print('done-part13')
