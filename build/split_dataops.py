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
    (r'(?s)    public void showLog\(String name\) \{.*?\n    \}\n',
     '''    public void showLog(String name) {
        dataOps().showLog(name);
    }
''', 'showLog'),
    (r'(?s)    @Override\n    public void clearLogs\(\) \{.*?\n    \}\n',
     '''    @Override
    public void clearLogs() {
        dataOps().clearLogs();
    }
''', 'clearLogs'),
    (r'(?s)    /\*\* 只清对话：界面 \+ 内存历史 \+ chat\.json。模型、设置、工作区都不动。 \*/\n    @Override\n    public void clearChatHistory\(\) \{.*?\n    \}\n',
     '''    /** 只清对话：界面 + 内存历史 + chat.json。模型、设置、工作区都不动。 */
    @Override
    public void clearChatHistory() {
        dataOps().clearChatHistory();
    }
''', 'clearChatHistory'),
    (r'(?s)    /\*\* 清空工作区里的文件（README 会在下次进入工作区时自动重建）。 \*/\n    @Override\n    public void clearWorkspace\(\) \{.*?\n    \}\n',
     '''    /** 清空工作区里的文件（README 会在下次进入工作区时自动重建）。 */
    @Override
    public void clearWorkspace() {
        dataOps().clearWorkspace();
    }
''', 'clearWorkspace'),
    (r'(?s)    private void deleteTree\(File f\) \{\n        Util\.deleteTree\(f\);\n    \}\n',
     '', 'deleteTree'),
    (r'(?s)    /\*\* 一键清空历史信息.*?\n    @Override\n    public void factoryReset\(\) \{.*?\n    \}\n',
     '''    /** 一键清空历史信息：全部对话会话（含回收站副本） + 日志 + 工作区，模型与设置保留。 */
    @Override
    public void factoryReset() {
        dataOps().factoryReset();
    }
''', 'factoryReset'),
    (r'(?s)    @Override\n    public String dataSummary\(\) \{.*?\n    \}\n',
     '''    @Override
    public String dataSummary() {
        return dataOps().summary();
    }
''', 'dataSummary'),
]

for pat, new, tag in reps:
    repblock(pat, new, tag)

anchor = '    private SessionUi sessionUi;\n'
if anchor not in s:
    print('MISS anchor'); sys.exit(1)
add = anchor + '''
    /** 日志与数据清理。逻辑在 DataOps，这里只做转发。 */
    private DataOps dataOps;

    private DataOps dataOps() {
        if (dataOps == null) {
            dataOps = new DataOps(this, new DataOps.Host() {
                @Override
                public File filesDir() {
                    return getFilesDir();
                }

                @Override
                public Workspace ws() {
                    return ws;
                }

                @Override
                public EditorView editor() {
                    return editor;
                }

                @Override
                public ChatView chat() {
                    return chat;
                }

                @Override
                public Agent agent() {
                    return agent;
                }

                @Override
                public SessionStore sessions() {
                    return sessions;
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
                public void saveChat() {
                    MainActivity.this.saveChat();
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
        return dataOps;
    }
'''
s = s.replace(anchor, add, 1)
print('OK field')

io.open(m, 'w', encoding='utf-8', newline='').write(s)
print('written', len(s))
