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

s = load('EditorView.java')

# ---------- 56. 下拉选中回调晚到时会重复打开同一个文件 ----------
s = rep(s,
'''    private boolean loading = false;
''',
'''    private boolean loading = false;
    /** 程序自己设定的选中位置。回调可能晚于 loading 复位才到，用它挡掉那次重复打开。 */
    private int expectPos = -1;
''', 'editor-field')

s = rep(s,
'''            public void onItemSelected(AdapterView<?> parent, View view, int position, long id) {
                if (loading) return;
                String name = adapter.getItem(position);
                if (name != null) openFile(name);
            }''',
'''            public void onItemSelected(AdapterView<?> parent, View view, int position, long id) {
                if (loading) return;
                // refresh() 里已经把文件名主动打开过了；Spinner 的回调有时是排在消息队列里
                // 稍后才执行的，等它到的时候 loading 已经复位，于是同一个文件被读第二遍，
                // 用户刚打的字会被磁盘上的旧内容盖掉。
                if (position == expectPos) {
                    expectPos = -1;
                    return;
                }
                String name = adapter.getItem(position);
                if (name != null) openFile(name);
            }''', 'editor-callback')

s = rep(s,
'''        loading = true;
        spinner.setSelection(idx);
        loading = false;
        openFile(names[idx]);''',
'''        expectPos = idx;
        loading = true;
        spinner.setSelection(idx);
        loading = false;
        openFile(names[idx]);''', 'editor-refresh')

s = rep(s,
'''                if (keep.equals(adapter.getItem(i))) {
                    loading = true;
                    spinner.setSelection(i);
                    loading = false;
                    break;
                }''',
'''                if (keep.equals(adapter.getItem(i))) {
                    expectPos = i;
                    loading = true;
                    spinner.setSelection(i);
                    loading = false;
                    break;
                }''', 'editor-refresh-files')

# ---------- 57. 运行前落盘失败要说出来 ----------
s = rep(s,
'''        ws.writeText(current, editor.getText().toString());
        info.setText(current + " · 已保存并运行…");''',
'''        // 以前不检查写盘结果：写失败也照样去跑，跑的是磁盘上的旧版本，
        // 屏幕上的输出和编辑器里的代码对不上，看着像「程序没生效」。
        if (!ws.writeText(current, editor.getText().toString())) {
            Toast.makeText(ctx, "保存失败，这次不运行（先看工作区是否可写）", Toast.LENGTH_LONG).show();
            info.setText(current + " · 保存失败，未运行");
            return;
        }
        info.setText(current + " · 已保存并运行…");''', 'editor-runcheck')
save('EditorView.java', s)
print('done-part17')
