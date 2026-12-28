param([Parameter(Mandatory=$true)][string]$text, [int]$waitMs = 3000)
$adb = "D:\codeagent\sdk\platform-tools\adb.exe"
# 1) 点输入框；2) 清掉残留文字；3) 输入；4) 按 dump 里真实的“发送”按钮坐标点下去
& $adb shell input tap 420 2493 | Out-Null
Start-Sleep -Milliseconds 1200
& $adb shell 'input keyevent 123; i=0; while [ $i -lt 220 ]; do input keyevent 67; i=$((i+1)); done' | Out-Null
Start-Sleep -Milliseconds 800
& $adb shell input text $text | Out-Null
Start-Sleep -Milliseconds 1500
& $adb shell uiautomator dump /sdcard/_say.xml | Out-Null
& $adb pull /sdcard/_say.xml "D:\codeagent\shots\_say.xml" 2>&1 | Out-Null
& python "D:\codeagent\tools\edittext.py" "D:\codeagent\shots\_say.xml" | Select-Object -First 1
$line = & python "D:\codeagent\tools\sendbounds.py" "D:\codeagent\shots\_say.xml"
if ($line -like "OK*") {
  $parts = $line -split '\s+'
  $x = [int]$parts[1]; $y = [int]$parts[2]
  & $adb shell input tap $x $y | Out-Null
  Start-Sleep -Milliseconds $waitMs
  "sent: $text @($x,$y)"
} else {
  "SEND-BUTTON-NOT-FOUND: $line"
}
