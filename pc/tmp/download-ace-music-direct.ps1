$ErrorActionPreference = 'Stop'
$url = 'https://modelscope.cn/models/audio-cpp/ACE-Music-V1-Flash-GGUF/resolve/master/ace-music-v1-flash-q4_0.gguf'
$size = 4889678528
$parts = 8
$dir = 'D:\codeagent\dl\ace-music-parts'
$out = 'D:\codeagent\dl\ace-music-v1-flash-q4_0.gguf'
New-Item -ItemType Directory -Force -Path $dir | Out-Null
$chunk = [math]::Ceiling($size / $parts)
$procs = @()
for ($i = 0; $i -lt $parts; $i++) {
  $start = $i * $chunk
  $end = [math]::Min($size - 1, $start + $chunk - 1)
  $file = Join-Path $dir ("part{0:D2}.bin" -f $i)
  if ((Test-Path $file) -and ((Get-Item $file).Length -eq ($end - $start + 1))) { continue }
  if (Test-Path $file) { Remove-Item $file -Force }
  $args = @('--interface','172.29.196.8','-L','--retry','6','--retry-delay','2','-sS','-r',"$start-$end",'-o',$file,$url)
  $procs += Start-Process -FilePath 'curl.exe' -ArgumentList $args -PassThru -WindowStyle Hidden
}
foreach ($p in $procs) { $p.WaitForExit(); if ($p.ExitCode -ne 0) { throw "curl part failed: $($p.ExitCode)" } }
$all = @()
for ($i = 0; $i -lt $parts; $i++) {
  $start = $i * $chunk
  $end = [math]::Min($size - 1, $start + $chunk - 1)
  $file = Join-Path $dir ("part{0:D2}.bin" -f $i)
  $want = $end - $start + 1
  $got = (Get-Item $file).Length
  if ($got -ne $want) { throw "part $i size $got != $want" }
  $all += $file
}
if (Test-Path $out) { Remove-Item $out -Force }
cmd /c "copy /b $($all -join '+') `"$out`"" | Out-Null
$hash = (Get-FileHash $out -Algorithm SHA256).Hash.ToLower()
$len = (Get-Item $out).Length
[pscustomobject]@{ Path=$out; Length=$len; Sha256=$hash; Expect=4889678528; Match=($hash -eq '6c29a9a25f1f4f4d303f36437f0a7055d4ecffcedb7d6a8885d61370fb66b9b3') } | ConvertTo-Json -Compress
