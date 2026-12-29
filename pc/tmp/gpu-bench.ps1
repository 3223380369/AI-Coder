param(
  [int]$Ngl,
  [int]$Port,
  [string]$Exe,
  [string]$Tag
)

$ErrorActionPreference = 'Stop'
$model = 'D:\codeagent\dl\Qwen3.5-0.8B-Q4_K_M.gguf'
$dir = Split-Path $Exe -Parent
$err = "D:\codeagent\pc\tmp\bench-$Tag.err.log"
$out = "D:\codeagent\pc\tmp\bench-$Tag.out.log"
Remove-Item $err, $out -ErrorAction SilentlyContinue

$args = @('-m', $model, '-c', '4096', '-ngl', "$Ngl", '-t', '8', '--host', '127.0.0.1', '--port', "$Port")
$p = Start-Process -FilePath $Exe -ArgumentList $args -WorkingDirectory $dir -RedirectStandardError $err -RedirectStandardOutput $out -PassThru -WindowStyle Hidden
$ready = $false
for ($i = 0; $i -lt 120; $i++) {
  Start-Sleep -Milliseconds 500
  try {
    $h = Invoke-RestMethod -Uri "http://127.0.0.1:$Port/health" -TimeoutSec 2
    if ($h.status -eq 'ok') { $ready = $true; break }
  } catch {}
}
if (-not $ready) {
  if (-not $p.HasExited) { Stop-Process -Id $p.Id -Force }
  Write-Output "FAILED $Tag"
  Get-Content $err -Tail 30
  exit 1
}

$body = @{
  prompt = "用户：请用一句中文回答：图形加速是否生效？`n助手："
  n_predict = 24
  temperature = 0
  stream = $false
} | ConvertTo-Json -Depth 5

# 第一次用于编译着色器/预热，第二次才计时。
Invoke-RestMethod -Uri "http://127.0.0.1:$Port/completion" -Method Post -ContentType 'application/json' -Body $body -TimeoutSec 180 | Out-Null
$resp = Invoke-RestMethod -Uri "http://127.0.0.1:$Port/completion" -Method Post -ContentType 'application/json' -Body $body -TimeoutSec 180
$t = $resp.timings
[pscustomobject]@{
  Tag = $Tag
  Ngl = $Ngl
  PromptTok = $t.prompt_n
  PromptPerSec = [math]::Round($t.prompt_per_second, 2)
  GenTok = $t.predicted_n
  GenPerSec = [math]::Round($t.predicted_per_second, 2)
  Reply = $resp.content
} | ConvertTo-Json -Compress

Start-Sleep -Milliseconds 300
if (-not $p.HasExited) { Stop-Process -Id $p.Id -Force }
Start-Sleep -Seconds 1
Write-Output '--- backend lines ---'
Select-String -Path $err -Pattern 'Vulkan|offload|n_gpu_layers|model loaded|llama_model_load' | Select-Object -First 20 | ForEach-Object { $_.Line }
