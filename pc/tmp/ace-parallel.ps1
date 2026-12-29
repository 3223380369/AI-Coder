$ErrorActionPreference = 'Stop'
$url = 'https://modelscope.cn/models/audio-cpp/audio.cpp-gguf/resolve/master/ACE-Step1.5-GGUF/turbo/ace-step-1.5-turbo-q8_0.gguf'
$target = 6185468096
$expectedSha = '1F0015F81C10A1182531E6207C7AEAA060B8CAD3470A2F88DAA3CB74ED636E63'
$bindIp = '172.29.196.8'
$dir = 'D:\codeagent\dl\music'
$part = Join-Path $dir 'ace-step-1.5-turbo-q8_0.gguf.part'
$final = Join-Path $dir 'ace-step-1.5-turbo-q8_0.gguf'
$log = 'D:\codeagent\pc\tmp\ace-parallel.log'
Set-Content -LiteralPath $log -Value ''
function Log([string]$m) {
  $line = ('[{0:HH:mm:ss}] {1}' -f (Get-Date), $m)
  Add-Content -LiteralPath $log -Value $line
  Write-Output $line
}
function FileLen([string]$p) {
  if (Test-Path -LiteralPath $p) { return (Get-Item -LiteralPath $p).Length }
  return 0
}
Log '开始多线程续传 ACE-Step'
Log "绑定网卡 IP=$bindIp（手机 USB 网络）"
if (Test-Path -LiteralPath $final) {
  $f = Get-Item -LiteralPath $final
  if ($f.Length -eq $target) {
    $h = (Get-FileHash -LiteralPath $final -Algorithm SHA256).Hash
    if ($h -eq $expectedSha) { Log "最终文件已存在且 SHA256 正确：$($f.Length) 字节"; exit 0 }
  }
}
# 先探测服务端是否真的支持 Range，避免 6 个连接各自拉整文件
$probe = Join-Path $dir 'ace-range-probe.bin'
Remove-Item -LiteralPath $probe -Force -ErrorAction SilentlyContinue
$probeCode = & curl.exe --interface $bindIp -L --silent --show-error --max-time 20 -r 0-1023 -o $probe -w '%{http_code}' $url 2>$null
$probeLen = FileLen $probe
Log "Range 探测：HTTP=$probeCode 长度=$probeLen"
Remove-Item -LiteralPath $probe -Force -ErrorAction SilentlyContinue
if ($probeCode -ne '206' -or $probeLen -ne 1024) { Log '服务端未按 1024 字节返回 Range，停止多线程方案'; exit 7 }
# 只停掉这个模型的旧单线程 curl，不动其它下载
Get-CimInstance Win32_Process -Filter "Name='curl.exe'" -ErrorAction SilentlyContinue |
  Where-Object { $_.CommandLine -like '*ace-step-1.5-turbo-q8_0*' } |
  ForEach-Object { Log "停止旧 curl PID=$($_.ProcessId)"; Stop-Process -Id $_.ProcessId -Force -ErrorAction SilentlyContinue }
Start-Sleep -Seconds 2
if (-not (Test-Path -LiteralPath $part)) { Log '缺少 .part，无法续传'; exit 2 }
$current = (Get-Item -LiteralPath $part).Length
Log "续传起点=$current 字节，目标=$target 字节，剩余=$($target-$current) 字节"
if ($current -gt $target) { Log '.part 超过目标大小，停止'; exit 2 }
if ($current -eq $target) { Log '已下满，直接校验'; }
$chunkCount = 6
$chunkFiles = @()
$procs = @()
if ($current -lt $target) {
  $remaining = $target - $current
  $chunkSize = [math]::Ceiling($remaining / $chunkCount)
  Log "分片数=$chunkCount，单片约=$chunkSize 字节"
  for ($i = 0; $i -lt $chunkCount; $i++) {
    $start = $current + [int64]$i * [int64]$chunkSize
    if ($start -ge $target) { break }
    $end = [math]::Min($target - 1, $start + $chunkSize - 1)
    $chunk = "$part.chunk$i"
    Remove-Item -LiteralPath $chunk -Force -ErrorAction SilentlyContinue
    Remove-Item -LiteralPath "$chunk.out" -Force -ErrorAction SilentlyContinue
    Remove-Item -LiteralPath "$chunk.err" -Force -ErrorAction SilentlyContinue
    $chunkFiles += [pscustomobject]@{ Path = $chunk; Start = $start; End = $end; Expected = ($end - $start + 1) }
    $args = @('--interface', $bindIp, '-L', '--fail', '--retry', '8', '--retry-delay', '2', '--connect-timeout', '30', '--silent', '--show-error', '-r', "$start-$end", '-o', $chunk, $url)
    $p = Start-Process -FilePath 'curl.exe' -ArgumentList $args -NoNewWindow -PassThru -RedirectStandardOutput "$chunk.out" -RedirectStandardError "$chunk.err"
    $procs += $p
    Log "启动分片 $i：$start-$end（$($end-$start+1) 字节）PID=$($p.Id)"
  }
  while ($true) {
    $alive = @($procs | Where-Object { Get-Process -Id $_.Id -ErrorAction SilentlyContinue })
    $have = (FileLen $part)
    foreach ($c in $chunkFiles) { $have += (FileLen $c.Path) }
    $pct = [math]::Round($have / $target * 100, 2)
    Log "进度 $pct%：$have / $target 字节，活动分片 $($alive.Count)/$($procs.Count)"
    if ($alive.Count -eq 0) { break }
    Start-Sleep -Seconds 10
  }
}
# 校验分片大小
$bad = @()
foreach ($c in $chunkFiles) {
  $got = FileLen $c.Path
  if ($got -ne $c.Expected) { $bad += "$($c.Path) 期望 $($c.Expected) 实际 $got"; Log "分片异常：$($c.Path) 期望 $($c.Expected) 实际 $got" }
}
if ($bad.Count -gt 0) { Log '存在不完整分片，停止合并'; exit 3 }
$merged = "$part.merged"
Remove-Item -LiteralPath $merged -Force -ErrorAction SilentlyContinue
$out = [System.IO.File]::Open($merged, [System.IO.FileMode]::Create, [System.IO.FileAccess]::Write)
try {
  $in = [System.IO.File]::OpenRead($part)
  try { $in.CopyTo($out) } finally { $in.Dispose() }
  foreach ($c in $chunkFiles) {
    $in = [System.IO.File]::OpenRead($c.Path)
    try { $in.CopyTo($out) } finally { $in.Dispose() }
  }
} finally { $out.Dispose() }
$mergedLen = FileLen $merged
Log "合并完成：$mergedLen 字节"
if ($mergedLen -ne $target) { Log '合并后大小不符，保留 .merged 不覆盖'; exit 4 }
$sha = (Get-FileHash -LiteralPath $merged -Algorithm SHA256).Hash
Log "SHA256=$sha"
if ($sha -ne $expectedSha) { Log 'SHA256 不匹配，保留 .merged 不覆盖'; exit 5 }
Remove-Item -LiteralPath $final -Force -ErrorAction SilentlyContinue
Move-Item -LiteralPath $merged -Destination $final -Force
Remove-Item -LiteralPath $part -Force -ErrorAction SilentlyContinue
foreach ($c in $chunkFiles) {
  Remove-Item -LiteralPath $c.Path -Force -ErrorAction SilentlyContinue
  Remove-Item -LiteralPath "$($c.Path).out" -Force -ErrorAction SilentlyContinue
  Remove-Item -LiteralPath "$($c.Path).err" -Force -ErrorAction SilentlyContinue
}
$finalLen = FileLen $final
$finalSha = (Get-FileHash -LiteralPath $final -Algorithm SHA256).Hash
Log "完成：$final 大小=$finalLen SHA256=$finalSha"
if ($finalLen -eq $target -and $finalSha -eq $expectedSha) { exit 0 } else { exit 6 }
