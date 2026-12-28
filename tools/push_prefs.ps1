param([string]$File = "D:\codeagent\shots\prefs_vl.xml")
$adb = "D:\codeagent\sdk\platform-tools\adb.exe"
$pkg = "com.codeagent.local"
& $adb shell "am force-stop $pkg" | Out-Null
Start-Sleep -Seconds 2
# 推到 /data/local/tmp（shell 可写），再让 run-as 用应用身份 cp 进私有目录。
# adb 偶尔会「报 pushed 但文件没落地」（设备短暂忙），所以推完必须回读确认，失败重试。
$ok = $false
for ($i = 0; $i -lt 3; $i++) {
    & $adb push $File /data/local/tmp/prefs_push.xml 2>&1 | Out-Null
    $sz = (& $adb shell "ls -l /data/local/tmp/prefs_push.xml 2>/dev/null") -join ""
    if ($sz -match "\d+\s+\d{4}-\d{2}-\d{2}") { $ok = $true; break }
    Start-Sleep -Seconds 1
}
if (-not $ok) { "PUSH_FAIL"; exit 1 }
& $adb shell "run-as $pkg cp /data/local/tmp/prefs_push.xml shared_prefs/codeagent.xml"
& $adb shell "run-as $pkg chmod 600 shared_prefs/codeagent.xml"
& $adb shell "rm -f /data/local/tmp/prefs_push.xml" | Out-Null
"--- 回读校验 ---"
$xml = (& $adb exec-out run-as $pkg cat shared_prefs/codeagent.xml) -join "`n"
if ($xml -match '<string name="model_path">([^<]+)<') { "model_path = " + $Matches[1] }
if ($xml -match '<boolean name="audio_native" value="(\w+)"') { "audio_native = " + $Matches[1] }
if ($xml -match '<boolean name="vision_on" value="(\w+)"') { "vision_on = " + $Matches[1] }
