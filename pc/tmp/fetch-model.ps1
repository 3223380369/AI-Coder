param(
  [Parameter(Mandatory=$true)][string]$Url,
  [Parameter(Mandatory=$true)][string]$Out,
  [Parameter(Mandatory=$true)][long]$Size,
  [Parameter(Mandatory=$true)][string]$Sha,
  [Parameter(Mandatory=$true)][string]$Log
)
$ErrorActionPreference = 'Stop'
$part = $Out + '.part'
New-Item -ItemType Directory -Force -Path (Split-Path $Out) | Out-Null
New-Item -ItemType Directory -Force -Path (Split-Path $Log) | Out-Null

function Write-Log([string]$m) {
  $line = (Get-Date -Format 'yyyy-MM-dd HH:mm:ss') + ' ' + $m
  Add-Content -LiteralPath $Log -Value $line -Encoding utf8
  Write-Output $line
}

Write-Log "TARGET $Out"
Write-Log "SIZE $Size SHA256 $Sha"

if (Test-Path -LiteralPath $Out) {
  $finalLen = (Get-Item -LiteralPath $Out).Length
  if ($finalLen -eq $Size) {
    $finalHash = (Get-FileHash -Algorithm SHA256 -LiteralPath $Out).Hash.ToLower()
    if ($finalHash -eq $Sha.ToLower()) { Write-Log 'ALREADY_COMPLETE'; exit 0 }
    Write-Log "FINAL_HASH_MISMATCH $finalHash"
    exit 3
  }
  Write-Log "FINAL_SIZE_MISMATCH $finalLen"
  exit 2
}

if (Test-Path -LiteralPath $part) {
  $have = (Get-Item -LiteralPath $part).Length
  if ($have -gt $Size) {
    Write-Log "PART_TOO_LARGE $have, removing"
    Remove-Item -LiteralPath $part -Force
  } elseif ($have -eq $Size) {
    Write-Log 'PART_FULL, skip curl'
  } else {
    Write-Log "RESUME_FROM $have"
  }
} else {
  Write-Log 'START_FROM_0'
}

if (-not (Test-Path -LiteralPath $part) -or (Get-Item -LiteralPath $part).Length -ne $Size) {
  & curl.exe -L --fail --retry 10 --retry-all-errors --retry-delay 3 --connect-timeout 30 --speed-time 120 --speed-limit 1024 -C - -o $part $Url 2>&1 | Tee-Object -FilePath $Log -Append
  if ($LASTEXITCODE -ne 0) { Write-Log "CURL_EXIT $LASTEXITCODE"; exit $LASTEXITCODE }
}

$got = (Get-Item -LiteralPath $part).Length
Write-Log "DOWNLOADED $got"
if ($got -ne $Size) { Write-Log "SIZE_MISMATCH expected=$Size actual=$got"; exit 2 }

$hash = (Get-FileHash -Algorithm SHA256 -LiteralPath $part).Hash.ToLower()
Write-Log "HASH $hash"
if ($hash -ne $Sha.ToLower()) { Write-Log "SHA256_MISMATCH expected=$Sha"; exit 3 }

Move-Item -LiteralPath $part -Destination $Out -Force
Write-Log 'DONE_VERIFIED'
