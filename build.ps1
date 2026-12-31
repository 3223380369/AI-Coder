param(
  [string]$Root = (Split-Path -Parent $MyInvocation.MyCommand.Path),
  [string]$Abi  = "arm64-v8a",
  [switch]$RebuildNative
)

$ErrorActionPreference = "Stop"
$Root = (Resolve-Path -LiteralPath $Root).Path
$env:CODEAGENT_ROOT = $Root

function Resolve-FirstDir([object[]]$Candidates) {
  foreach ($c in $Candidates) {
    if ($c -and (Test-Path -LiteralPath $c -PathType Container)) {
      return (Resolve-Path -LiteralPath $c).Path
    }
  }
  return ""
}

function Read-LocalSdk {
  $lp = Join-Path $Root "local.properties"
  if (-not (Test-Path -LiteralPath $lp)) { return "" }
  $line = Get-Content -LiteralPath $lp | Where-Object { $_ -match '^sdk\.dir=' } | Select-Object -First 1
  if (-not $line) { return "" }
  $v = ($line -replace '^sdk\.dir=', '').Trim()
  return $v.Replace('\:', ':').Replace('\\', '\')
}

$jdkCandidates = @()
foreach ($p in @($env:CODEAGENT_JDK, $env:JAVA_HOME)) { if ($p) { $jdkCandidates += $p } }
foreach ($base in @((Join-Path $Root "tools\jdk"), (Join-Path $Root "jdk"), (Join-Path $Root ".jdk"))) {
  if (Test-Path -LiteralPath $base) {
    $jdkCandidates += $base
    Get-ChildItem -LiteralPath $base -Directory -ErrorAction SilentlyContinue |
      ForEach-Object { $jdkCandidates += $_.FullName }
  }
}
$jdk = ""
foreach ($c in $jdkCandidates) {
  if ($c -and (Test-Path -LiteralPath (Join-Path $c "bin\java.exe"))) { $jdk = (Resolve-Path -LiteralPath $c).Path; break }
}
if (-not $jdk) { throw "找不到 JDK：请设置 JAVA_HOME / CODEAGENT_JDK，或在 tools\jdk 放任意 JDK 17+" }
$env:JAVA_HOME = $jdk
$env:PATH = "$env:JAVA_HOME\bin;$env:PATH"

$sdk = Resolve-FirstDir @(
  $env:CODEAGENT_SDK, $env:ANDROID_SDK_ROOT, $env:ANDROID_HOME, (Read-LocalSdk),
  (Join-Path $Root "sdk"), (Join-Path $Root "tools\sdk")
)
if (-not $sdk) { throw "找不到 Android SDK：请设置 ANDROID_HOME / ANDROID_SDK_ROOT / CODEAGENT_SDK，或在 sdk\ 放 SDK" }
$env:ANDROID_SDK_ROOT = $sdk
$env:ANDROID_HOME = $sdk

$proj = Join-Path $Root "proj"
$build = Join-Path $Root "build"
if (-not (Test-Path (Join-Path $sdk "platforms"))) { throw "Android SDK 缺少 platforms：$sdk" }
if (-not (Test-Path (Join-Path $proj "java"))) { throw "找不到 proj\java" }

$ndk = Get-ChildItem (Join-Path $sdk "ndk") -Directory -ErrorAction SilentlyContinue |
  Sort-Object Name -Descending | Select-Object -First 1
$cmake = Get-ChildItem (Join-Path $sdk "cmake") -Directory -ErrorAction SilentlyContinue |
  Sort-Object Name -Descending | Select-Object -First 1
$cmakeExe = if ($cmake) { Join-Path $cmake.FullName "bin\cmake.exe" } else { "cmake.exe" }
$ninjaExe = if ($cmake) { Join-Path $cmake.FullName "bin\ninja.exe" } else { "ninja.exe" }
$jobs = if ($env:CODEAGENT_BUILD_JOBS) { [Math]::Max(1, [int]$env:CODEAGENT_BUILD_JOBS) } else { [Math]::Max(1, [Environment]::ProcessorCount) }

function Build-Native([string]$Name, [string]$SourceDir, [string]$BuildDir, [string]$OutputSo) {
  if ((-not $RebuildNative) -and (Test-Path $OutputSo)) {
    # 以前只要 .so 在就跳过：改了 jni 源码却忘了加 -RebuildNative，装进包里还是旧库，
    # 表现就是「明明改了却没效果」。现在比时间戳，源码比产物新就照常重编。
    $soTime = (Get-Item -LiteralPath $OutputSo).LastWriteTimeUtc
    $newer = @()
    if (Test-Path $SourceDir) {
      $newer = Get-ChildItem -LiteralPath $SourceDir -Recurse -File -ErrorAction SilentlyContinue |
        Where-Object { $_.LastWriteTimeUtc -gt $soTime } |
        Select-Object -First 1
    }
    if (-not $newer) {
      Write-Host "== native $Name 已存在且源码没有更新，跳过（-RebuildNative 可强制重编） =="
      return
    }
    Write-Host "== native $Name 源码比产物新，自动重编 =="
  }
  if (-not (Test-Path $SourceDir)) {
    throw "缺少 $SourceDir，请先运行 tools\fetch_src.ps1 拉取上游源码"
  }
  if (-not $ndk) { throw "找不到 Android NDK：请在 $sdk\ndk\ 安装任意 NDK" }
  $toolchain = Join-Path $ndk.FullName "build\cmake\android.toolchain.cmake"
  Write-Host "== native $Name =="
  & $cmakeExe -S $SourceDir -B $BuildDir -G Ninja `
    "-DCMAKE_TOOLCHAIN_FILE=$toolchain" `
    "-DANDROID_ABI=$Abi" "-DANDROID_PLATFORM=android-24" `
    "-DCMAKE_BUILD_TYPE=Release" "-DCMAKE_MAKE_PROGRAM=$ninjaExe"
  if ($LASTEXITCODE -ne 0) { throw "cmake configure failed: $Name" }
  $log = & $cmakeExe --build $BuildDir -j $jobs 2>&1
  $code = $LASTEXITCODE
  if ($code -ne 0) {
    $text = ($log | Out-String)
    # 2026-12-30 实测坑：ggml 的通用 repack.cpp 与 arch/*/repack.cpp 同名对象都叫 repack.cpp.o，
    # 增量重建时 ar 会把两份同名成员都塞进 libggml-cpu.a，链接阶段就报
    #   duplicate symbol: ggml_gemm_q4_0_4x8_q8_0 ...
    # 干净配置一次编完不会出现（加成 member 时 CMake 已处理），所以这里识别到就整目录重来一次。
    if ($text -match 'duplicate symbol') {
      Write-Host "== native $Name 出现重复符号（增量归档污染），清空构建目录后重编一次 =="
      Remove-Item -LiteralPath $BuildDir -Recurse -Force
      & $cmakeExe -S $SourceDir -B $BuildDir -G Ninja `
        "-DCMAKE_TOOLCHAIN_FILE=$toolchain" `
        "-DANDROID_ABI=$Abi" "-DANDROID_PLATFORM=android-24" `
        "-DCMAKE_BUILD_TYPE=Release" "-DCMAKE_MAKE_PROGRAM=$ninjaExe" | Out-Null
      if ($LASTEXITCODE -ne 0) { throw "cmake reconfigure failed: $Name" }
      $log = & $cmakeExe --build $BuildDir -j $jobs 2>&1
      $code = $LASTEXITCODE
    }
    if ($code -ne 0) {
      ($log | Select-Object -Last 25) | ForEach-Object { Write-Host $_ }
      throw "cmake build failed: $Name"
    }
  }
  ($log | Select-Object -Last 1) | ForEach-Object { Write-Host $_ }
}

$env:CODEAGENT_ABI = $Abi
# 不同架构的 native 产物分目录放，避免给模拟器编 x86_64 时把手机的 arm64 库覆盖掉。
$abiSuf = if ($Abi -eq "arm64-v8a") { "" } elseif ($Abi -eq "x86_64") { "-x64" } else { "-" + $Abi }
Write-Host "== 构建目标 Abi=$Abi 后缀=$abiSuf 目录=$build/native$abiSuf =="
Build-Native "llama.cpp" (Join-Path $proj "jni") (Join-Path $build ("native" + $abiSuf)) (Join-Path $build ("native" + $abiSuf + "\libllamajni.so"))
Build-Native "whisper.cpp" (Join-Path $proj "jni_audio") (Join-Path $build ("audio" + $abiSuf)) (Join-Path $build ("audio" + $abiSuf + "\libwhisperjni.so"))

Write-Host "== java + dex =="
& python (Join-Path $Root "tools\build.py")
if ($LASTEXITCODE -ne 0) { throw "build.py failed" }

Write-Host "== package + sign =="
& python (Join-Path $Root "tools\pack_apk.py")
if ($LASTEXITCODE -ne 0) { throw "pack_apk.py failed" }

Write-Host "DONE -> $build\out\AI-Coder-debug.apk"
