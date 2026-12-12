param(
  [string]$Root = (Split-Path -Parent $MyInvocation.MyCommand.Path),
  [string]$Abi  = "arm64-v8a",
  [switch]$RebuildNative
)

$ErrorActionPreference = "Stop"
$Root = (Resolve-Path -LiteralPath $Root).Path
$env:CODEAGENT_ROOT = $Root

$proj = Join-Path $Root "proj"
$build = Join-Path $Root "build"
$sdk = if ($env:ANDROID_SDK_ROOT) { $env:ANDROID_SDK_ROOT } else { Join-Path $Root "sdk" }
$localJdk = Join-Path $Root "tools\jdk\jdk-17.0.21.1+2"
if (Test-Path $localJdk) {
  $env:JAVA_HOME = $localJdk
} elseif (-not $env:JAVA_HOME) {
  throw "找不到 JDK 17：请设置 JAVA_HOME，或放到 tools\jdk\jdk-17.0.21.1+2"
}
$env:PATH = "$env:JAVA_HOME\bin;$env:PATH"

if (-not (Test-Path (Join-Path $sdk "platforms\android-35\android.jar"))) {
  throw "找不到 Android SDK platform 35：请设置 ANDROID_SDK_ROOT，或放到 sdk\"
}
if (-not (Test-Path (Join-Path $proj "java"))) { throw "找不到 proj\java" }

$ndk = Get-ChildItem (Join-Path $sdk "ndk") -Directory -ErrorAction SilentlyContinue |
  Sort-Object Name -Descending | Select-Object -First 1
$cmake = Get-ChildItem (Join-Path $sdk "cmake") -Directory -ErrorAction SilentlyContinue |
  Sort-Object Name -Descending | Select-Object -First 1
$cmakeExe = if ($cmake) { Join-Path $cmake.FullName "bin\cmake.exe" } else { "cmake.exe" }
$ninjaExe = if ($cmake) { Join-Path $cmake.FullName "bin\ninja.exe" } else { "ninja.exe" }

function Build-Native([string]$Name, [string]$SourceDir, [string]$BuildDir, [string]$OutputSo) {
  if ((-not $RebuildNative) -and (Test-Path $OutputSo)) {
    Write-Host "== native $Name 已存在，跳过（-RebuildNative 可强制重编） =="
    return
  }
  if (-not (Test-Path $SourceDir)) {
    throw "缺少 $SourceDir，请先运行 tools\fetch_src.ps1 拉取上游源码"
  }
  if (-not $ndk) { throw "找不到 Android NDK：请安装 NDK 27 到 sdk\ndk\" }
  $toolchain = Join-Path $ndk.FullName "build\cmake\android.toolchain.cmake"
  Write-Host "== native $Name =="
  & $cmakeExe -S $SourceDir -B $BuildDir -G Ninja `
    "-DCMAKE_TOOLCHAIN_FILE=$toolchain" `
    "-DANDROID_ABI=$Abi" "-DANDROID_PLATFORM=android-24" `
    "-DCMAKE_BUILD_TYPE=Release" "-DCMAKE_MAKE_PROGRAM=$ninjaExe"
  if ($LASTEXITCODE -ne 0) { throw "cmake configure failed: $Name" }
  & $cmakeExe --build $BuildDir -j 8
  if ($LASTEXITCODE -ne 0) { throw "cmake build failed: $Name" }
}

Build-Native "llama.cpp" (Join-Path $proj "jni") (Join-Path $build "native") (Join-Path $build "native\libllamajni.so")
Build-Native "whisper.cpp" (Join-Path $proj "jni_audio") (Join-Path $build "audio") (Join-Path $build "audio\libwhisperjni.so")

Write-Host "== java + dex =="
& python (Join-Path $Root "tools\build.py")
if ($LASTEXITCODE -ne 0) { throw "build.py failed" }

Write-Host "== package + sign =="
& python (Join-Path $Root "tools\pack_apk.py")
if ($LASTEXITCODE -ne 0) { throw "pack_apk.py failed" }

Write-Host "DONE -> $build\out\AI-Coder-debug.apk"
