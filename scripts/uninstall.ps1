[CmdletBinding()]
param(
  [string]$ProfileDir = $env:DSH_PROFILE_DIR
)

$ErrorActionPreference = 'Stop'

if (-not $ProfileDir -or $ProfileDir.Trim() -eq '') {
  $dshuProfile = Join-Path $env:USERPROFILE '.dsh-uncensored\profiles\desktop'
  $dshProfile = Join-Path $env:USERPROFILE '.dsh\profiles\desktop'
  if (Test-Path -LiteralPath (Join-Path $dshuProfile 'package.json')) {
    $ProfileDir = $dshuProfile
  } elseif (Test-Path -LiteralPath (Join-Path $dshProfile 'package.json')) {
    $ProfileDir = $dshProfile
  } else {
    throw "未找到 DSHU / DSH desktop profile，请通过 -ProfileDir 指定。"
  }
}

$ProfileDir = (Resolve-Path -LiteralPath $ProfileDir).Path
$packageJsonPath = Join-Path $ProfileDir 'package.json'
$stamp = Get-Date -Format 'yyyyMMdd-HHmmss'
Copy-Item -LiteralPath $packageJsonPath -Destination "$packageJsonPath.bak-dsh-tgbot-rm-$stamp" -Force

$raw = Get-Content -LiteralPath $packageJsonPath -Raw -Encoding UTF8
$json = $raw | ConvertFrom-Json

if ($json.dependencies -and $json.dependencies.PSObject.Properties['dsh-tgbot']) {
  $json.dependencies.PSObject.Properties.Remove('dsh-tgbot')
}
if ($json.dsh -and $json.dsh.profile -and $json.dsh.profile.bundles) {
  $json.dsh.profile.bundles = @($json.dsh.profile.bundles | Where-Object { $_ -ne 'dsh-tgbot' })
}

[System.IO.File]::WriteAllText(
  $packageJsonPath,
  ($json | ConvertTo-Json -Depth 12) + "`n",
  (New-Object System.Text.UTF8Encoding($false))
)

$target = Join-Path $ProfileDir 'node_modules\dsh-tgbot'
if (Test-Path -LiteralPath $target) {
  Remove-Item -Recurse -Force -LiteralPath $target
  Write-Host "已移除: $target"
}
Write-Host '卸载完成。重启 DSHU 生效（本地配置仍保留在 ~/.dsh-uncensored/tgbot）。' -ForegroundColor Green
