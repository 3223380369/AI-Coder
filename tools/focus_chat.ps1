param([string]$adb = "D:\codeagent\sdk\platform-tools\adb.exe")
for ($i = 0; $i -lt 6; $i++) {
    & $adb shell input tap 400 2480 | Out-Null
    Start-Sleep -Milliseconds 500
    & $adb shell uiautomator dump /sdcard/ui.xml 2>&1 | Out-Null
    & $adb pull /sdcard/ui.xml "D:\codeagent\build\ui_focus.xml" 2>&1 | Out-Null
    $s = Get-Content "D:\codeagent\build\ui_focus.xml" -Raw
    $idx = $s.IndexOf('focused="true"')
    if ($idx -lt 0) { continue }
    $seg = $s.Substring([Math]::Max(0, $idx - 320), 340)
    if ($seg -match 'text="(问我|.*让我搜资料)') {
        "FOCUS_OK"
        exit 0
    }
}
"FOCUS_FAIL"
