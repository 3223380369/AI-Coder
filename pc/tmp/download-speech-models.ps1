$ErrorActionPreference = 'Stop'
$jobs = @(
  @{
    Name = 'Qwen3-TTS 1.7B CustomVoice Q8'
    Url = 'https://modelscope.cn/models/audio-cpp/audio.cpp-gguf/resolve/master/Qwen3-TTS-12Hz-1.7B-CustomVoice-GGUF/qwen3-tts-12hz-1.7b-customvoice-q8_0.gguf'
    Out = 'D:\codeagent\dl\tts\qwen3-tts-12hz-1.7b-customvoice-q8_0.gguf'
    Size = 2817055200
  },
  @{
    Name = 'Qwen3-ASR 1.7B Q8'
    Url = 'https://modelscope.cn/models/audio-cpp/audio.cpp-gguf/resolve/master/Qwen3-ASR-1.7B-GGUF/qwen3-asr-1.7b-q8_0.gguf'
    Out = 'D:\codeagent\dl\asr\qwen3-asr-1.7b-q8_0.gguf'
    Size = 2473017600
  }
)
foreach ($j in $jobs) {
  $part = $j.Out + '.part'
  if (-not (Test-Path $j.Out) -and (Test-Path $part)) { Move-Item -LiteralPath $part -Destination $j.Out -Force }
  New-Item -ItemType Directory -Force -Path (Split-Path $j.Out) | Out-Null
  Write-Host "== $($j.Name) =="
  & curl.exe -L --fail --retry 6 --retry-delay 3 -C - --connect-timeout 30 -o $j.Out $j.Url
  if ($LASTEXITCODE -ne 0) { throw "下载失败：$($j.Name)，curl 退出码 $LASTEXITCODE" }
  $actual = (Get-Item -LiteralPath $j.Out).Length
  if ($actual -ne $j.Size) { throw "大小不符：$($j.Name) 期望 $($j.Size)，实际 $actual" }
  Write-Host "完成：$($j.Out)  $actual 字节"
}
Write-Host '两个语音模型均已下载并通过大小校验。'
