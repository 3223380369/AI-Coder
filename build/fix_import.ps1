$p = 'D:\codeagent\proj\java\com\codeagent\local\MainActivity.java'
$lines = Get-Content -LiteralPath $p
$newBlock = @'
            // 这里以前是自己写的一套复制：直接 new FileOutputStream(目标) 覆盖同名文件。
            // 当用户选的就是 Download/gguf 里已有的那份模型时，源和目标其实是同一个文件，
            // 一开流就把源文件截成 0 字节，随后「文件太小」判定失败、再把目标删掉——
            // 表面上只是「导入失败」，实际是把用户原来的模型删了。
            // 现在统一走 ModelImport：先写临时文件、同名不覆盖、失败只清自己那份。
            ModelImport.copy(this, uri, "导入 GGUF", "正在导入模型文件…", ".gguf", true,
                    1024 * 1024, false, new ModelImport.Done() {
                        @Override
                        public void onReady(final java.io.File d, String warning) {
                            final String w = warning == null ? "" : warning;
                            applyWhenIdle(new Runnable() {
                                public void run() {
                                    engine.unload();
                                    loadedPath = "";
                                    prefs.setStr(Prefs.K_MODEL_PATH, d.getAbsolutePath());
                                    prefs.setStr(Prefs.K_MODE, "local");
                                    settings.rebuildInfo();
                                    settings.refreshModels();
                                    updateStatus();
                                    Toast.makeText(MainActivity.this,
                                            w.length() > 0 ? w : "已导入 " + d.getName(),
                                            Toast.LENGTH_LONG).show();
                                }
                            }, 100);
                        }
                    });
'@
$blockLines = $newBlock -split "`r?`n"
$out = @()
$out += $lines[0..1298]
$out += $blockLines
$out += $lines[1374..($lines.Count - 1)]
Set-Content -LiteralPath $p -Value $out -Encoding UTF8
"done, new count = " + (Get-Content -LiteralPath $p).Count
