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

repblock(r'(?s)    private void importSubModel\(final Uri uri, final String role\) \{.*?\n    \}\n',
'''    private void importSubModel(final Uri uri, final String role) {
        ModelImport.copy(this, uri, "导入子智能体模型",
                "正在导入 " + role + " 模型…\\n" + fileNameOf(uri),
                ".gguf", true, 1024 * 1024, false, new ModelImport.Done() {
                    @Override
                    public void onReady(File d, String warning) {
                        prefs.setStr("sub_" + role + "_path", d.getAbsolutePath());
                        if (settings != null) settings.setSubPath(role, d.getAbsolutePath());
                        Toast.makeText(MainActivity.this,
                                role + " 已导入：" + d.getName() + "（" + Util.humanSize(d.length()) + "）",
                                Toast.LENGTH_LONG).show();
                    }
                });
    }
''', 'importSubModel')

repblock(r'(?s)    private void importProjector\(final Uri uri, final boolean forAudio\) \{.*?\n    \}\n',
'''    private void importProjector(final Uri uri, final boolean forAudio) {
        ModelImport.copy(this, uri, forAudio ? "导入音频 mmproj" : "导入 mmproj",
                forAudio ? "正在导入音频投影器…" : "正在导入视觉投影器…",
                ".gguf", true, 4L * 1024 * 1024, true, new ModelImport.Done() {
                    @Override
                    public void onReady(File d, String warning) {
                        if (forAudio) {
                            prefs.setStr(Prefs.K_AUDIO_MMPROJ, d.getAbsolutePath());
                        } else {
                            prefs.setStr(Prefs.K_MMPROJ, d.getAbsolutePath());
                            prefs.setB(Prefs.K_VISION, true);
                        }
                        // 换投影器必须重挂：旧 mctx 还指向上一个文件
                        engine.unload();
                        loadedPath = "";
                        settings.rebuildInfo();
                        updateStatus();
                        Toast.makeText(MainActivity.this, warning.length() > 0 ? warning
                                : (forAudio ? "已导入音频投影器，发带音频的消息会重新加载并挂上"
                                            : "已导入 mmproj，发一句话会重新加载并挂上"),
                                Toast.LENGTH_LONG).show();
                    }
                });
    }
''', 'importProjector')

repblock(r'(?s)    private void importAsrModel\(final Uri uri\) \{.*?\n    \}\n',
'''    private void importAsrModel(final Uri uri) {
        ModelImport.copy(this, uri, "导入 whisper 模型", "正在导入语音模型…",
                ".bin", false, 20L * 1024 * 1024, false, new ModelImport.Done() {
                    @Override
                    public void onReady(File d, String warning) {
                        prefs.setStr(Prefs.K_ASR_MODEL, d.getAbsolutePath());
                        prefs.setB(Prefs.K_ASR_ON, true);
                        asr.unload();
                        asrLoadedPath = "";
                        settings.refreshAudioInfo();
                        Toast.makeText(MainActivity.this, "已导入语音模型 " + d.getName(),
                                Toast.LENGTH_LONG).show();
                    }
                });
    }
''', 'importAsrModel')

io.open(m, 'w', encoding='utf-8', newline='').write(s)
print('written', len(s))
