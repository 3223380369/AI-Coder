# 把语音/音频模型推到手机并放进 App 私有目录（手机连上后跑一次即可）
# 用法：pwsh -NoProfile -File D:\codeagent\tools\push_audio_models.ps1 [-SkipOmni]
param([switch]$SkipOmni)

$adb = "D:\codeagent\sdk\platform-tools\adb.exe"
$pkg = "com.codeagent.local"
$dl  = "D:\codeagent\dl"

function Need($path) {
    if (-not (Test-Path $path)) {
        Write-Host "缺少文件：$path" -ForegroundColor Red
        exit 1
    }
}

$files = @("$dl\ggml-small-q5_1.bin")
if (-not $SkipOmni) {
    $files += "$dl\Qwen2.5-Omni-3B-Q4_K_M.gguf"
    $files += "$dl\mmproj-omni-q8.gguf"
}
foreach ($f in $files) { Need $f }

& $adb devices
$dev = (& $adb devices) -match "\sdevice$"
if (-not $dev) { Write-Host "手机没连上（adb devices 为空）" -ForegroundColor Red; exit 1 }

# 1) 先落到 /sdcard/Download/gguf，用户自己也能看见
& $adb shell mkdir -p /sdcard/Download/gguf
foreach ($f in $files) {
    $name = Split-Path $f -Leaf
    $size = [math]::Round((Get-Item $f).Length / 1MB, 1)
    Write-Host "推送 $name（$size MB）…"
    & $adb push $f "/sdcard/Download/gguf/$name"
}

# 2) 再复制进 App 私有目录（App 只能读自己的 files/）
& $adb shell "run-as $pkg mkdir -p files/models"
foreach ($f in $files) {
    $name = Split-Path $f -Leaf
    Write-Host "复制进 App：$name"
    & $adb shell "run-as $pkg cp /sdcard/Download/gguf/$name files/models/$name"
    & $adb shell "run-as $pkg ls -l files/models/$name"
}

Write-Host ""
Write-Host "完成。App 里：设置 → 音频处理 会自动认出 ggml-*.bin；" -ForegroundColor Green
Write-Host "原生音频需要换主模型为 Qwen2.5-Omni-3B-Q4_K_M.gguf 并选 mmproj-omni-q8.gguf。" -ForegroundColor Green
