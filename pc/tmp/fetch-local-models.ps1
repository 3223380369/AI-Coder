$ErrorActionPreference = 'Stop'
$fetch = 'D:\codeagent\pc\tmp\fetch-model.ps1'
$items = @(
  @{
    Name = 'Qwen3-ASR 0.6B Q8'
    Url  = 'https://modelscope.cn/models/audio-cpp/audio.cpp-gguf/resolve/master/Qwen3-ASR-0.6B-GGUF/qwen3-asr-0.6b-q8_0.gguf'
    Out  = 'D:\codeagent\dl\asr\qwen3-asr-0.6b-q8_0.gguf'
    Size = 1151279968
    Sha  = '5c53bbb9a6b2ade85c16c290c560658ca18b78a23c323378528f1f945683fcbe'
    Log  = 'D:\codeagent\pc\tmp\dl-asr06.log'
  },
  @{
    Name = 'Qwen3.5-9B Q4_K_M'
    Url  = 'https://hf-mirror.com/unsloth/Qwen3.5-9B-GGUF/resolve/3885219b6810b007914f3a7950a8d1b469d598a5/Qwen3.5-9B-Q4_K_M.gguf'
    Out  = 'D:\codeagent\dl\qwen3.5-9b\Qwen3.5-9B-Q4_K_M.gguf'
    Size = 5680522464
    Sha  = '03b74727a860a56338e042c4420bb3f04b2fec5734175f4cb9fa853daf52b7e8'
    Log  = 'D:\codeagent\pc\tmp\dl-qwen35-9b.log'
  },
  @{
    Name = 'Qwen3.5-9B mmproj F16'
    Url  = 'https://hf-mirror.com/unsloth/Qwen3.5-9B-GGUF/resolve/3885219b6810b007914f3a7950a8d1b469d598a5/mmproj-F16.gguf'
    Out  = 'D:\codeagent\dl\qwen3.5-9b\mmproj-F16.gguf'
    Size = 918166080
    Sha  = 'f70dc3509053962b0d0d3ee8a7eacebf5d60aa560cad78254ae8698516ae029f'
    Log  = 'D:\codeagent\pc\tmp\dl-qwen35-9b-mmproj.log'
  },
  @{
    Name = 'ACE-Step 1.5 Turbo Q8'
    Url  = 'https://modelscope.cn/models/audio-cpp/audio.cpp-gguf/resolve/master/ACE-Step1.5-GGUF/turbo/ace-step-1.5-turbo-q8_0.gguf'
    Out  = 'D:\codeagent\dl\music\ace-step-1.5-turbo-q8_0.gguf'
    Size = 6185468096
    Sha  = '1f0015f81c10a1182531e6207c7aeaa060b8cad3470a2f88daa3cb74ed636e63'
    Log  = 'D:\codeagent\pc\tmp\dl-ace-step.log'
  }
)
foreach ($it in $items) {
  Write-Output ("==== " + $it.Name + " ====")
  & $fetch -Url $it.Url -Out $it.Out -Size $it.Size -Sha $it.Sha -Log $it.Log
  if ($LASTEXITCODE -ne 0) { throw ("下载失败：" + $it.Name + " exit=" + $LASTEXITCODE) }
}
Write-Output 'ALL_DONE'
