$p = "D:\codeagent\shots\p3.xml"
if (-not (Test-Path $p)) { $p = "D:\codeagent\shots\p_live.xml" }
$x = Get-Content $p -Raw -Encoding UTF8
if ($x -match 'name="idle_unload"') {
    $x = $x -replace '<boolean name="idle_unload" value="false" />', '<boolean name="idle_unload" value="true" />'
} else {
    $x = $x -replace '</map>', '<boolean name="idle_unload" value="true" /></map>'
}
if ($x -match 'name="idle_min"') {
    $x = $x -replace '<int name="idle_min" value="\d+" />', '<int name="idle_min" value="1" />'
    $x = $x -replace '<string name="idle_min">\d+</string>', '<int name="idle_min" value="1" />'
} else {
    $x = $x -replace '</map>', '<int name="idle_min" value="1" /></map>'
}
Set-Content "D:\codeagent\shots\p4.xml" $x -Encoding UTF8 -NoNewline
Write-Output "ok"
