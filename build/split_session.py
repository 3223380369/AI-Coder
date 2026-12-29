import io, re, sys

m = r'D:\codeagent\proj\java\com\codeagent\local\MainActivity.java'
s = io.open(m, encoding='utf-8').read()

def repblock(pattern, newtext, tag):
    global s
    mm = re.search(pattern, s, re.S)
    if not mm:
        print('MISS', tag); sys.exit(1)
    s = s[:mm.start()] + newtext + s[mm.end():]
    print('OK', tag)

reps = [
    (r'(?s)    private void restoreChat\(\) \{.*?\n    \}\n',
     '''    private void restoreChat() {
        sessionsUi().restore();
    }
''', 'restoreChat'),
    (r'(?s)    /\*\* 当前会话保存到自己的文件，同时同步一份 chat\.json（备份/别处兼容用）。 \*/\n    private void saveChat\(\) \{.*?\n    \}\n',
     '''    private void saveChat() {
        sessionsUi().save();
    }
''', 'saveChat'),
    (r'(?s)    private void newSession\(\) \{.*?\n    \}\n',
     '''    private void newSession() {
        sessionsUi().newSession();
    }
''', 'newSession'),
    (r'(?s)    private void showSessions\(\) \{.*?\n    \}\n',
     '''    private void showSessions() {
        sessionsUi().show();
    }
''', 'showSessions'),
    (r'(?s)    private void switchSession\(String id\) \{.*?\n    \}\n',
     '''    private void switchSession(String id) {
        sessionsUi().switchTo(id);
    }
''', 'switchSession'),
    (r'(?s)    private void confirmDeleteSession\(final SessionStore\.Item it, final AlertDialog parent\) \{.*?\n    \}\n',
     '''    private void confirmDeleteSession(SessionStore.Item it, AlertDialog parent) {
        sessionsUi().delete(it, parent);
    }
''', 'confirmDeleteSession'),
]

for pat, new, tag in reps:
    repblock(pat, new, tag)

# 字段与宿主实现：插在 forceSaveEmpty 声明之后
anchor = '    private boolean forceSaveEmpty = false;\n'
if anchor not in s:
    print('MISS anchor'); sys.exit(1)
add = anchor + '''
    /** 会话界面（列表 / 切换 / 新建 / 删除）。逻辑在 SessionUi，这里只做转发与状态接线。 */
    private SessionUi sessionUi;

    private SessionUi sessionsUi() {
        if (sessionUi == null) {
            sessionUi = new SessionUi(this, new SessionUi.Host() {
                @Override
                public SessionStore store() {
                    return sessions;
                }

                @Override
                public Agent agent() {
                    return agent;
                }

                @Override
                public ChatView chat() {
                    return chat;
                }

                @Override
                public String currentId() {
                    return sessionId;
                }

                @Override
                public void useId(String id) {
                    sessionId = id;
                }

                @Override
                public boolean forceEmpty() {
                    return forceSaveEmpty;
                }

                @Override
                public void forceEmpty(boolean on) {
                    forceSaveEmpty = on;
                }

                @Override
                public void toast(String s) {
                    Toast.makeText(MainActivity.this, s, Toast.LENGTH_SHORT).show();
                }
            });
        }
        return sessionUi;
    }
'''
s = s.replace(anchor, add, 1)
print('OK field')

io.open(m, 'w', encoding='utf-8', newline='').write(s)
print('written', len(s))
