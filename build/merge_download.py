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

repblock(r'(?s)    public void downloadModel\(final String url, final String fileName\) \{.*?\n    \}\n',
'''    public void downloadModel(final String url, final String fileName) {
        ModelDownload.start(this, url, null, fileName, 1024 * 1024, true, "下载模型",
                "准备下载…\\n" + fileName, null, new ModelDownload.Done() {
                    @Override
                    public void onReady(File d) {
                        engine.unload();
                        loadedPath = "";
                        prefs.setStr(Prefs.K_MODEL_PATH, d.getAbsolutePath());
                        prefs.setStr(Prefs.K_MODE, "local");
                        settings.rebuildInfo();
                        updateStatus();
                        Toast.makeText(MainActivity.this, "模型已就绪，回到对话页开始使用",
                                Toast.LENGTH_LONG).show();
                    }
                });
    }
''', 'downloadModel')

repblock(r'(?s)    @Override\n    public void downloadAudioMmproj\(\) \{.*?\n    \}\n',
'''    @Override
    public void downloadAudioMmproj() {
        String url = "https://modelscope.cn/api/v1/models/ggml-org/Qwen2.5-Omni-3B-GGUF/repo"
                + "?Revision=master&FilePath=mmproj-Qwen2.5-Omni-3B-Q8_0.gguf";
        String fileName = "mmproj-Qwen2.5-Omni-3B-Q8_0.gguf";
        File dir = new File(getFilesDir(), "models");
        File dest = new File(dir, fileName);
        if (dest.exists() && dest.length() > 100L * 1024 * 1024) {
            prefs.setStr(Prefs.K_AUDIO_MMPROJ, dest.getAbsolutePath());
            settings.refreshAudioInfo();
            Toast.makeText(this, "音频投影器已在本地，直接选中", Toast.LENGTH_SHORT).show();
            return;
        }
        ModelDownload.start(this, url, null, fileName, 100L * 1024 * 1024, true, "下载音频投影器",
                "准备下载…\\n" + fileName + "（约 1.5GB）", null, new ModelDownload.Done() {
                    @Override
                    public void onReady(File d) {
                        prefs.setStr(Prefs.K_AUDIO_MMPROJ, d.getAbsolutePath());
                        engine.unload();
                        loadedPath = "";
                        settings.rebuildInfo();
                        Toast.makeText(MainActivity.this, "音频投影器已就绪，勾上「音频直接喂给模型」即可",
                                Toast.LENGTH_LONG).show();
                    }
                });
    }
''', 'downloadAudioMmproj')

repblock(r'(?s)    public void downloadAsrModel\(\) \{.*?\n    \}\n',
'''    public void downloadAsrModel() {
        String fileName = "ggml-small-q5_1.bin";
        String url = "https://hf-mirror.com/ggerganov/whisper.cpp/resolve/main/" + fileName;
        String altUrl = "https://huggingface.co/ggml-org/whisper.cpp/resolve/main/" + fileName;
        File dir = new File(getFilesDir(), "models");
        File dest = new File(dir, fileName);
        if (dest.exists() && dest.length() > 20L * 1024 * 1024) {
            prefs.setStr(Prefs.K_ASR_MODEL, dest.getAbsolutePath());
            prefs.setB(Prefs.K_ASR_ON, true);
            settings.refreshAudioInfo();
            Toast.makeText(this, "语音模型已在本地，直接启用", Toast.LENGTH_SHORT).show();
            return;
        }
        ModelDownload.start(this, url, altUrl, fileName, 20L * 1024 * 1024, false, "下载语音模型",
                "准备下载…\\n" + fileName + "（约 190MB）",
                "也可以手动把 " + fileName + " 放进 Download 目录后用「选择 whisper 模型」导入",
                new ModelDownload.Done() {
                    @Override
                    public void onReady(File d) {
                        prefs.setStr(Prefs.K_ASR_MODEL, d.getAbsolutePath());
                        prefs.setB(Prefs.K_ASR_ON, true);
                        asr.unload();
                        asrLoadedPath = "";
                        settings.refreshAudioInfo();
                        Toast.makeText(MainActivity.this,
                                "语音模型已就位（" + Util.humanSize(d.length()) + "），🎤 可直接用",
                                Toast.LENGTH_LONG).show();
                    }
                });
    }
''', 'downloadModelAsr')

io.open(m, 'w', encoding='utf-8', newline='').write(s)
print('written', len(s))
