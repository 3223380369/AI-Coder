$adb = "D:\codeagent\sdk\platform-tools\adb.exe"
& $adb shell am force-stop com.codeagent.local
& $adb shell "run-as com.codeagent.local cat shared_prefs/codeagent.xml" > D:\codeagent\shots\p5.xml
$x = Get-Content D:\codeagent\shots\p5.xml -Raw -Encoding UTF8
function Set-Pref([string]$x, [string]$name, [string]$xml) {
    if ($x -match "name=`"$name`"") {
        $x = $x -replace "<[a-z]+ name=`"$name`"[^/]*/>", $xml
        $x = $x -replace "<string name=`"$name`">[^<]*</string>", $xml
        $x = $x -replace "<int name=`"$name`" value=`"[^`"]*`" />", $xml
        $x = $x -replace "<boolean name=`"$name`" value=`"[^`"]*`" />", $xml
    } else {
        $x = $x -replace '</map>', ($xml + '</map>')
    }
    return $x
}
$x = Set-Pref $x "http_on" '<boolean name="http_on" value="true" />'
$x = Set-Pref $x "http_lan" '<boolean name="http_lan" value="true" />'
$x = Set-Pref $x "http_token" '<string name="http_token">test123</string>'
Set-Content D:\codeagent\shots\p6.xml $x -Encoding UTF8 -NoNewline
powershell -ExecutionPolicy Bypass -File D:\codeagent\tools\push_prefs.ps1 -File D:\codeagent\shots\p6.xml | Select-Object -Last 2
& $adb shell am start -n com.codeagent.local/.MainActivity > $null
Start-Sleep -Seconds 5
& $adb shell "run-as com.codeagent.local grep -a 'http_' shared_prefs/codeagent.xml"
& $adb shell "run-as com.codeagent.local tail -2 files/debug_http.txt"
