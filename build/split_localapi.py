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

# 1) syncHttpServer -> 转发
repblock(r'(?s)    private void syncHttpServer\(\) \{.*?\n    \}\n',
'''    private void syncHttpServer() {
        localApi().sync();
    }
''', 'syncHttpServer')

# 2) httpChat + httpIdleUnload 删除（两者相邻，httpChat 在前）
repblock(r'(?s)    /\*\* API 请求的推理入口：和 App 内对话共用一份已加载模型，避免两份权重抢内存。 \*/\n    private String httpChat\(String sys, String user, int maxTok\) throws Exception \{.*?\n    \}\n',
'', 'httpChat')

repblock(r'(?s)    /\*\* 空闲看门狗回调：只卸「为 API 加载」的那一份，App 内刚用过的不动。 \*/\n    private boolean httpIdleUnload\(\) \{.*?\n    \}\n',
'', 'httpIdleUnload')

# 3) httpCard -> 静态卡片
repblock(r'(?s)    /\*\* 连接卡：把地址、端口、令牌、怎么用写在一起，复制给别的设备就能照做。 \*/\n    @Override\n    public String httpCard\(\) \{.*?\n    \}\n',
'''    /** 连接卡：把地址、端口、令牌、怎么用写在一起，复制给别的设备就能照做。 */
    @Override
    public String httpCard() {
        return LocalApi.card(prefs);
    }
''', 'httpCard')

# 4) onDestroy 里的 httpApi.stop()
repblock(r'(?s)        try \{\n            if \(httpApi != null\) httpApi\.stop\(\);\n        \} catch \(Throwable ignored\) \{\n        \}\n',
'''        try {
            if (localApi != null) localApi.stop();
        } catch (Throwable ignored) {
        }
''', 'onDestroy stop')

# 5) 删除 httpApi / httpLanBound / httpLock 字段
for line in ['    private HttpServer httpApi;', '    private boolean httpLanBound = false;',
             '    private final Object httpLock = new Object();']:
    pat = r'(?m)^' + re.escape(line) + r'\r?\n'
    s2 = re.sub(pat, '', s)
    if s2 == s:
        print('MISS field', line)
    s = s2
print('OK fields')

# 6) 字段与宿主实现
anchor = '    /** 日志与数据清理。逻辑在 DataOps，这里只做转发。 */\n'
if anchor not in s:
    print('MISS anchor'); sys.exit(1)
add = '''    /** 本机接口服务。逻辑在 LocalApi，这里只做状态接线。 */
    private LocalApi localApi;

    private LocalApi localApi() {
        if (localApi == null) {
            localApi = new LocalApi(this, new LocalApi.Host() {
                @Override
                public Agent agent() {
                    return agent;
                }

                @Override
                public LlmEngine engine() {
                    return engine;
                }

                @Override
                public Prefs prefs() {
                    return prefs;
                }

                @Override
                public String loadedPath() {
                    return loadedPath;
                }

                @Override
                public void loadedPath(String p) {
                    loadedPath = p;
                }

                @Override
                public boolean httpLoadedOnly() {
                    return httpLoadedOnly;
                }

                @Override
                public void httpLoadedOnly(boolean b) {
                    httpLoadedOnly = b;
                }

                @Override
                public void setHttpStatus(String s) {
                    if (settings != null) settings.setHttpStatus(s);
                }

                @Override
                public void statusChanged() {
                    updateStatus();
                }
            });
        }
        return localApi;
    }

'''
s = s.replace(anchor, add + anchor, 1)
print('OK field')

io.open(m, 'w', encoding='utf-8', newline='').write(s)
print('written', len(s))
