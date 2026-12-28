param(
  [Parameter(Mandatory=$true)][string]$ProjectDir,
  [string]$OutApk = ''
)

$ErrorActionPreference = 'Stop'

$TOOLS = 'D:\codeagent\tools\android'
$JDK   = Join-Path $TOOLS 'jdk17'
$SDK   = Join-Path $TOOLS 'sdk'
$BT    = Join-Path $SDK 'build-tools\34.0.0'
$PLAT  = Join-Path $SDK 'platforms\android-34\android.jar'

$env:JAVA_HOME = $JDK
$env:ANDROID_HOME = $SDK
$env:ANDROID_SDK_ROOT = $SDK
$env:Path = "$JDK\bin;$BT;$env:Path"

$ProjectDir = (Resolve-Path $ProjectDir).Path
if (-not $OutApk) { $OutApk = Join-Path $ProjectDir 'build\out\app-debug.apk' }
$outDir = Split-Path $OutApk -Parent
New-Item -ItemType Directory -Force -Path $outDir | Out-Null

$work = Join-Path $ProjectDir 'build\work'
if (Test-Path $work) { Remove-Item -Recurse -Force $work }
New-Item -ItemType Directory -Force -Path $work | Out-Null

$manifest = Join-Path $ProjectDir 'AndroidManifest.xml'
if (-not (Test-Path $manifest)) { throw "缺少 AndroidManifest.xml：$manifest" }
$resDir = Join-Path $ProjectDir 'res'
$assetsDir = Join-Path $ProjectDir 'assets'
$srcDir = Join-Path $ProjectDir 'src'
if (-not (Test-Path $srcDir)) { throw "缺少 src 目录：$srcDir" }

$resZip = Join-Path $work 'res.zip'
if (Test-Path $resDir) {
  & (Join-Path $BT 'aapt2.exe') compile --dir $resDir -o $resZip
  if ($LASTEXITCODE -ne 0) { throw 'aapt2 compile 失败' }
}

$genDir = Join-Path $work 'gen'
New-Item -ItemType Directory -Force -Path $genDir | Out-Null
$baseApk = Join-Path $work 'base.apk'

$linkArgs = @('link','-o',$baseApk,'-I',$PLAT,'--manifest',$manifest,'--java',$genDir,
  '--min-sdk-version','21','--target-sdk-version','34','--auto-add-overlay')
if (Test-Path $resZip) { $linkArgs += @('-R',$resZip) }
if (Test-Path $assetsDir) { $linkArgs += @('-A',$assetsDir) }
& (Join-Path $BT 'aapt2.exe') @linkArgs
if ($LASTEXITCODE -ne 0) { throw 'aapt2 link 失败' }

$classesDir = Join-Path $work 'classes'
New-Item -ItemType Directory -Force -Path $classesDir | Out-Null

$javaFiles = @()
$javaFiles += Get-ChildItem -Path $genDir -Recurse -Filter *.java -ErrorAction SilentlyContinue
$javaFiles += Get-ChildItem -Path $srcDir -Recurse -Filter *.java -ErrorAction SilentlyContinue
if (-not $javaFiles -or $javaFiles.Count -eq 0) { throw '没有找到任何 java 源文件' }
$javacArgs = @('-encoding','UTF-8','-source','8','-target','8','-bootclasspath',$PLAT,'-classpath',$PLAT,'-d',$classesDir,'-nowarn')
foreach ($f in $javaFiles) { $javacArgs += $f.FullName }

& (Join-Path $JDK 'bin\javac.exe') @javacArgs
if ($LASTEXITCODE -ne 0) { throw 'javac 编译失败' }

$dexDir = Join-Path $work 'dex'
New-Item -ItemType Directory -Force -Path $dexDir | Out-Null
$classFiles = Get-ChildItem -Path $classesDir -Recurse -Filter *.class
$d8Args = @('--release','--min-api','21','--lib',$PLAT,'--output',$dexDir)
foreach ($f in $classFiles) { $d8Args += $f.FullName }
& (Join-Path $BT 'd8.bat') @d8Args
if ($LASTEXITCODE -ne 0) { throw 'd8 转 dex 失败' }

Copy-Item (Join-Path $dexDir 'classes.dex') (Join-Path $work 'classes.dex') -Force
Push-Location $work
try {
  & (Join-Path $BT 'aapt.exe') add $baseApk 'classes.dex'
  if ($LASTEXITCODE -ne 0) { throw 'aapt add 失败' }
} finally { Pop-Location }

$aligned = Join-Path $work 'aligned.apk'
& (Join-Path $BT 'zipalign.exe') -f 4 $baseApk $aligned
if ($LASTEXITCODE -ne 0) { throw 'zipalign 失败' }

$ks = Join-Path $TOOLS 'debug.keystore'
if (-not (Test-Path $ks)) {
  & (Join-Path $JDK 'bin\keytool.exe') -genkeypair -keystore $ks -alias androiddebugkey -storepass android -keypass android -keyalg RSA -keysize 2048 -validity 10000 -dname 'CN=Android Debug,O=Android,C=US' | Out-Null
  if ($LASTEXITCODE -ne 0) { throw '生成签名密钥失败' }
}

if (Test-Path $OutApk) { Remove-Item -Force $OutApk }
& (Join-Path $BT 'apksigner.bat') sign --ks $ks --ks-pass pass:android --key-pass pass:android --v1-signing-enabled true --v2-signing-enabled true --out $OutApk $aligned
if ($LASTEXITCODE -ne 0) { throw 'apksigner 签名失败' }

& (Join-Path $BT 'apksigner.bat') verify --print-certs $OutApk | Out-Null
if ($LASTEXITCODE -ne 0) { throw '签名校验未通过' }

Write-Output ("打包完成：" + $OutApk)
Write-Output ("大小：" + [math]::Round((Get-Item $OutApk).Length / 1KB, 1) + " KB")
