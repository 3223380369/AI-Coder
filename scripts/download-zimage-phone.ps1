$ErrorActionPreference = 'Stop'
$dest = 'D:\codeagent\dl\z-image'
New-Item -ItemType Directory -Force -Path $dest | Out-Null
$curl = (Get-Command curl.exe).Source
$iface = '172.29.196.8'
$files = @(
  @{ Name = 'z_image_turbo-Q4_K.gguf'; Url = 'https://www.modelscope.cn/models/leejet/Z-Image-Turbo-GGUF/resolve/master/z_image_turbo-Q4_K.gguf'; Size = 3864250304 },
  @{ Name = 'Qwen3-4B-Instruct-2507-Q4_K_M.gguf'; Url = 'https://www.modelscope.cn/models/unsloth/Qwen3-4B-Instruct-2507-GGUF/resolve/master/Qwen3-4B-Instruct-2507-Q4_K_M.gguf'; Size = 2497281120 },
  @{ Name = 'ae.safetensors'; Url = 'https://www.modelscope.cn/models/Comfy-Org/z_image_turbo/resolve/master/split_files/vae/ae.safetensors'; Size = 335304388 }
)
foreach ($f in $files) {
  $out = Join-Path $dest $f.Name
  if ((Test-Path $out) -and ((Get-Item $out).Length -eq $f.Size)) {
    Write-Output ("SKIP {0} {1}" -f $f.Name, $f.Size)
    continue
  }
  Write-Output ("START {0} {1}" -f $f.Name, $f.Size)
  for ($attempt = 0; $attempt -lt 30; $attempt++) {
    if ((Test-Path $out) -and ((Get-Item $out).Length -eq $f.Size)) { break }
    $curlArgs = @('-4', '-L', '--noproxy', '*', '--interface', $iface, '--retry', '5', '--retry-delay', '2', '--connect-timeout', '20', '--speed-time', '30', '--speed-limit', '1024', '-sS', '-o', $out)
    if ((Test-Path $out) -and ((Get-Item $out).Length -gt 0)) { $curlArgs += @('-C', '-') }
    & $curl @curlArgs $f.Url
    Start-Sleep -Seconds 2
  }
  if (-not (Test-Path $out)) { throw "MISSING $($f.Name)" }
  $len = (Get-Item $out).Length
  if ($len -ne $f.Size) { throw "INCOMPLETE $($f.Name) $len/$($f.Size)" }
  Write-Output ("DONE {0} {1}" -f $f.Name, $len)
}
Write-Output 'ALL-DONE'
