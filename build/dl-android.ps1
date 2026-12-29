// 从国内镜像下载模拟器与系统镜像，带进度输出
$ErrorActionPreference = 'Stop'
$ProgressPreference = 'SilentlyContinue'

$targets = @(
  @{ Url = 'https://mirrors.cloud.tencent.com/AndroidSDK/emulator-windows_x64-16970787.zip'; Out = 'D:\codeagent\dl\emulator.zip' },
  @{ Url = 'https://mirrors.cloud.tencent.com/AndroidSDK/sys-img/google_apis/x86_64-34_r14.zip'; Out = 'D:\codeagent\dl\sysimg34.zip' }
)

if (-not (Test-Path 'D:\codeagent\dl')) { New-Item -ItemType Directory -Path 'D:\codeagent\dl' | Out-Null }

foreach ($t in $targets) {
  if (Test-Path $t.Out) {
    $sz = (Get-Item $t.Out).Length
    Write-Output ("skip " + $t.Out + " exists " + [math]::Round($sz/1MB,1) + " MB")
    continue
  }
  Write-Output ("start " + $t.Out)
  $req = [System.Net.HttpWebRequest]::Create($t.Url)
  $req.Method = 'GET'
  $req.Timeout = 60000
  $req.ReadWriteTimeout = 60000
  $resp = $req.GetResponse()
  $total = $resp.ContentLength
  $in = $resp.GetResponseStream()
  $out = [System.IO.File]::Create($t.Out)
  $buf = New-Object byte[] 262144
  $got = 0
  $last = 0
  while (($n = $in.Read($buf, 0, $buf.Length)) -gt 0) {
    $out.Write($buf, 0, $n)
    $got += $n
    if ($got - $last -ge 20MB) {
      $last = $got
      $pct = if ($total -gt 0) { [math]::Round($got * 100 / $total, 1) } else { 0 }
      Write-Output ("  " + $pct + "% " + [math]::Round($got/1MB,1) + " MB")
    }
  }
  $out.Close(); $in.Close(); $resp.Close()
  Write-Output ("done " + $t.Out + " " + [math]::Round($got/1MB,1) + " MB")
}
Write-Output 'ALL-DONE'
