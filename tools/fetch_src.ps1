param(
  [string]$Root = (Split-Path -Parent (Split-Path -Parent $MyInvocation.MyCommand.Path))
)

# 拉取原生依赖的上游源码（版本与 proj/jni、proj/jni_audio 里的 CMake 引用一致）
# llama.cpp 1.1.1 / whisper.cpp 1.9.6，只下载 tag 源码 zip，不拉整个 git 历史。

$ErrorActionPreference = "Stop"
$Root = (Resolve-Path -LiteralPath $Root).Path
$dl = Join-Path $Root "dl"
New-Item -ItemType Directory -Force -Path $dl | Out-Null

$items = @(
  @{
    Name = "llama.cpp"
    Url  = "https://codeload.github.com/ggml-org/llama.cpp/zip/refs/tags/v1.1.1"
    Dest = Join-Path $Root "src\llamacpp\llama.cpp-master"
    Zip  = Join-Path $dl "llama.cpp-1.1.1.zip"
  },
  @{
    Name = "whisper.cpp"
    Url  = "https://codeload.github.com/ggml-org/whisper.cpp/zip/refs/tags/v1.9.6"
    Dest = Join-Path $Root "src\whisper.cpp-master"
    Zip  = Join-Path $dl "whisper.cpp-1.9.6.zip"
  }
)

foreach ($it in $items) {
  if (Test-Path (Join-Path $it.Dest "CMakeLists.txt")) {
    Write-Host "== $($it.Name) 已存在，跳过 =="
    continue
  }
  Write-Host "== 下载 $($it.Name) =="
  & curl.exe -L --fail --retry 3 --retry-delay 2 -o $it.Zip $it.Url
  if ($LASTEXITCODE -ne 0) { throw "下载失败：$($it.Url)" }

  $tmp = Join-Path $dl ("tmp-" + $it.Name.Replace(".", "-"))
  Remove-Item -Recurse -Force $tmp -ErrorAction SilentlyContinue
  Expand-Archive -LiteralPath $it.Zip -DestinationPath $tmp -Force
  $srcDir = Get-ChildItem $tmp -Directory | Select-Object -First 1
  if (-not $srcDir) { throw "解压后找不到源码目录：$tmp" }

  New-Item -ItemType Directory -Force -Path (Split-Path -Parent $it.Dest) | Out-Null
  Move-Item -LiteralPath $srcDir.FullName -Destination $it.Dest
  Remove-Item -Recurse -Force $tmp -ErrorAction SilentlyContinue
  Remove-Item -Force $it.Zip -ErrorAction SilentlyContinue
  Write-Host "== $($it.Name) -> $($it.Dest) =="
}

Write-Host "原生源码就绪，可以运行 build.ps1"
