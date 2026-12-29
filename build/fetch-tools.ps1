# 一次性把 AI 助手常用的外部工具下载齐、解压到位、按工具分目录放好。
# 每个工具单独一个目录，避免同名 dll 互相覆盖；PATH 由程序启动时统一注入。
$ErrorActionPreference = 'Continue'
$root = 'D:\codeagent\pc\runtime\tools'
$tmp  = Join-Path $root '_pkg'
$unzip = 'D:\codeagent\pc\runtime\busybox\unzip.exe'
New-Item -ItemType Directory -Force -Path $root, $tmp | Out-Null

$items = @(
  @{ id='rg';      url='https://github.com/BurntSushi/ripgrep/releases/download/14.1.1/ripgrep-14.1.1-x86_64-pc-windows-msvc.zip'; pick='rg.exe'; mode='flat' },
  @{ id='fd';      url='https://github.com/sharkdp/fd/releases/download/v10.2.0/fd-v10.2.0-x86_64-pc-windows-msvc.zip'; pick='fd.exe'; mode='flat' },
  @{ id='jq';      url='https://github.com/jqlang/jq/releases/download/jq-1.7.1/jq-windows-amd64.exe'; pick='jq.exe'; mode='single' },
  @{ id='yq';      url='https://github.com/mikefarah/yq/releases/download/v4.44.3/yq_windows_amd64.exe'; pick='yq.exe'; mode='single' },
  @{ id='7zip';    url='https://www.7-zip.org/a/7zr.exe'; pick='7zr.exe'; mode='single' },
  @{ id='sqlite';  url='https://www.sqlite.org/2024/sqlite-tools-win-x64-3460000.zip'; pick='sqlite3.exe'; mode='flat' },
  @{ id='gh';      url='https://github.com/cli/cli/releases/download/v2.63.2/gh_2.63.2_windows_amd64.zip'; pick='gh.exe'; mode='flat' },
  @{ id='uv';      url='https://github.com/astral-sh/uv/releases/download/0.5.11/uv-x86_64-pc-windows-msvc.zip'; pick='uv.exe'; mode='flat' },
  @{ id='ytdlp';   url='https://github.com/yt-dlp/yt-dlp/releases/latest/download/yt-dlp.exe'; pick='yt-dlp.exe'; mode='single' },
  @{ id='astgrep'; url='https://github.com/ast-grep/ast-grep/releases/download/0.38.5/app-x86_64-pc-windows-msvc.zip'; pick='sg.exe'; mode='flat' },
  @{ id='pandoc';  url='https://github.com/jgm/pandoc/releases/download/3.6.3/pandoc-3.6.3-windows-x86_64.zip'; pick='pandoc.exe'; mode='flat' },
  @{ id='duckdb';  url='https://github.com/duckdb/duckdb/releases/download/v1.1.3/duckdb_cli-windows-amd64.zip'; pick='duckdb.exe'; mode='flat' },
  @{ id='git';     url='https://github.com/git-for-windows/git/releases/download/v2.47.1.windows.1/MinGit-2.47.1-64-bit.zip'; pick='git.exe'; mode='tree'; bin='cmd' }
)

$report = @()
foreach ($it in $items) {
  $dir = Join-Path $root $it.id
  $exePath = Get-ChildItem -Path $dir -Recurse -Filter $it.pick -ErrorAction SilentlyContinue | Select-Object -First 1
  if ($exePath) {
    $report += [pscustomobject]@{ 工具=$it.id; 结果='已存在，跳过'; 路径=$exePath.FullName }
    continue
  }
  $isExe = $it.url -match '\.exe$'
  $pkg = Join-Path $tmp ($it.id + $(if ($isExe) { '.exe' } else { '.zip' }))
  if (-not (Test-Path $pkg) -or (Get-Item $pkg).Length -lt 100000) {
    curl.exe -L --max-time 300 --retry 1 -s -o $pkg $it.url 2>&1 | Out-Null
  }
  $sz = (Get-Item $pkg -ErrorAction SilentlyContinue).Length
  if (-not $sz -or $sz -lt 50000) {
    $report += [pscustomobject]@{ 工具=$it.id; 结果='下载失败'; 路径='' }
    continue
  }
  New-Item -ItemType Directory -Force -Path $dir | Out-Null
  if ($isExe -or $it.mode -eq 'single') {
    Copy-Item $pkg (Join-Path $dir $it.pick) -Force
  } else {
    & $unzip -o -q $pkg -d $dir 2>&1 | Out-Null
  }
  # 解压后如果只有一层包裹目录，把它拍平，避免路径里多一层版本号
  if ($it.mode -ne 'tree') {
    $ents = Get-ChildItem $dir
    if ($ents.Count -eq 1 -and $ents[0].PSIsContainer) {
      Get-ChildItem $ents[0].FullName | ForEach-Object { Move-Item $_.FullName (Join-Path $dir $_.Name) -Force }
      Remove-Item $ents[0].FullName -Recurse -Force -ErrorAction SilentlyContinue
    }
  }
  $hit = Get-ChildItem -Path $dir -Recurse -Filter $it.pick -ErrorAction SilentlyContinue | Select-Object -First 1
  $report += [pscustomobject]@{
    工具 = $it.id
    结果 = $(if ($hit) { '已装好' } else { '解压后没找到主程序' })
    路径 = $(if ($hit) { $hit.FullName } else { '' })
  }
}
Write-Output '==== 结果 ===='
$report | Format-Table -AutoSize | Out-String -Width 200
$okCount = ($report | Where-Object { $_.结果 -in @('已装好','已存在，跳过') }).Count
Write-Output ("成功 " + $okCount + " / " + $items.Count)
