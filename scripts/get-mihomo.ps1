$ErrorActionPreference = 'Stop'
[Console]::OutputEncoding = [System.Text.Encoding]::UTF8
$OutputEncoding = [System.Text.Encoding]::UTF8

$HomeDir = $env:DSH_TGBOT_HOME
if (-not $HomeDir -or $HomeDir.Trim() -eq '') {
  $dshu = Join-Path $env:USERPROFILE '.dsh-uncensored'
  if (Test-Path -LiteralPath $dshu) {
    $HomeDir = Join-Path $dshu 'tgbot'
  } else {
    $HomeDir = Join-Path $env:USERPROFILE '.dsh\tgbot'
  }
}

$BinDir = Join-Path $HomeDir 'bin'
$TargetExe = Join-Path $BinDir 'mihomo.exe'
New-Item -ItemType Directory -Force -Path $BinDir | Out-Null

Write-Host '==> 正在查询 MetaCubeX/mihomo 最新 Windows amd64 版本...'
$Release = Invoke-RestMethod -Uri 'https://api.github.com/repos/MetaCubeX/mihomo/releases/latest' -Headers @{ 'User-Agent' = 'dsh-tgbot' } -TimeoutSec 20
$Asset = $Release.assets | Where-Object {
  $_.name -match '^mihomo-windows-amd64-v\d+\.\d+\.\d+\.zip$' -or $_.name -match '^mihomo-windows-amd64-compatible-v\d+\.\d+\.\d+\.zip$'
} | Select-Object -First 1
if (-not $Asset) {
  $Asset = $Release.assets | Where-Object { $_.name -like '*windows-amd64*.zip' -and $_.name -notlike '*go*' } | Select-Object -First 1
}
if (-not $Asset) { throw '未在最新版本中找到 windows-amd64 zip 资产' }

$ZipPath = Join-Path $BinDir $Asset.name
$ExtractDir = Join-Path $BinDir '_extract_tmp'
Write-Host "==> 下载 $($Asset.name) ..."
Invoke-WebRequest -Uri $Asset.browser_download_url -OutFile $ZipPath -TimeoutSec 120
if (Test-Path -LiteralPath $ExtractDir) { Remove-Item -Recurse -Force -LiteralPath $ExtractDir }
Expand-Archive -Path $ZipPath -DestinationPath $ExtractDir -Force
$ExeFound = Get-ChildItem -Path $ExtractDir -Filter '*.exe' -Recurse | Select-Object -First 1
if (-not $ExeFound) { throw '压缩包中未找到可执行文件' }
Copy-Item -LiteralPath $ExeFound.FullName -Destination $TargetExe -Force
Remove-Item -Recurse -Force -LiteralPath $ExtractDir, $ZipPath
Write-Host "==> 已就绪: $TargetExe"
