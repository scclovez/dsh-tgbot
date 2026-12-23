[CmdletBinding()]
param(
  [string]$PluginPath,
  [string]$ProfileDir = $env:DSH_PROFILE_DIR,
  [switch]$SkipCopy
)

$ErrorActionPreference = 'Stop'

if (-not $PluginPath -or $PluginPath.Trim() -eq '') {
  $PluginPath = Split-Path -Parent (Split-Path -Parent $PSCommandPath)
}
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
$PluginPath = (Resolve-Path -LiteralPath $PluginPath).Path
$packageJsonPath = Join-Path $ProfileDir 'package.json'

if (-not (Test-Path -LiteralPath $packageJsonPath)) {
  throw "找不到 profile package.json: $packageJsonPath"
}

$stamp = Get-Date -Format 'yyyyMMdd-HHmmss'
Copy-Item -LiteralPath $packageJsonPath -Destination "$packageJsonPath.bak-dsh-tgbot-$stamp" -Force
Write-Host "已备份: $packageJsonPath.bak-dsh-tgbot-$stamp"

$raw = Get-Content -LiteralPath $packageJsonPath -Raw -Encoding UTF8
$json = $raw | ConvertFrom-Json

if (-not $json.dependencies) {
  $json | Add-Member -NotePropertyName dependencies -NotePropertyValue ([pscustomobject]@{}) -Force
}
$spec = 'file:' + ($PluginPath -replace '\\', '/')
$json.dependencies | Add-Member -NotePropertyName 'dsh-tgbot' -NotePropertyValue $spec -Force

if (-not $json.dsh) {
  $json | Add-Member -NotePropertyName dsh -NotePropertyValue ([pscustomobject]@{ profile = [pscustomobject]@{ bundles = @() } }) -Force
}
if (-not $json.dsh.profile) {
  $json.dsh | Add-Member -NotePropertyName profile -NotePropertyValue ([pscustomobject]@{ bundles = @() }) -Force
}
$bundles = @($json.dsh.profile.bundles)
if ($bundles -notcontains 'dsh-tgbot') {
  $bundles += 'dsh-tgbot'
}
$json.dsh.profile.bundles = $bundles

# MUST write UTF-8 without BOM so DSHU JSON.parse accepts package.json!
[System.IO.File]::WriteAllText(
  $packageJsonPath,
  ($json | ConvertTo-Json -Depth 12) + "`n",
  (New-Object System.Text.UTF8Encoding($false))
)
Write-Host "已写入依赖 $spec 并加入 dsh.profile.bundles"

if (-not $SkipCopy) {
  $npm = Get-Command npm.cmd -ErrorAction SilentlyContinue
  if (-not $npm) { throw '未找到 npm.cmd，请先安装 Node.js >= 22.19.0' }
  Push-Location $PluginPath
  try {
    & $npm.Source install --omit=dev --ignore-scripts --legacy-peer-deps --no-audit --no-fund
    if ($LASTEXITCODE -ne 0) { throw '依赖安装失败' }
    & node (Join-Path $PluginPath 'scripts\build-client.mjs')
    if ($LASTEXITCODE -ne 0) { throw '构建 client.js 失败' }
  } finally {
    Pop-Location
  }

  $target = [System.IO.Path]::GetFullPath((Join-Path $ProfileDir 'node_modules\dsh-tgbot'))
  if (Test-Path -LiteralPath $target) {
    $backup = Join-Path $ProfileDir ('backup-dsh-tgbot-' + $stamp)
    Move-Item -LiteralPath $target -Destination $backup
    Write-Host "旧版本已备份到: $backup"
  }
  New-Item -ItemType Directory -Path $target -Force | Out-Null
  foreach ($entry in @('lib', 'scripts', 'deploy', 'cordis.patch.yml', 'package.json', 'LICENSE', 'README.md')) {
    $src = Join-Path $PluginPath $entry
    if (Test-Path -LiteralPath $src) {
      Copy-Item -LiteralPath $src -Destination $target -Recurse
    }
  }
  $depsDir = Join-Path $target 'node_modules'
  New-Item -ItemType Directory -Path $depsDir -Force | Out-Null
  Copy-Item -LiteralPath (Join-Path $PluginPath 'node_modules\yaml') -Destination $depsDir -Recurse
  Write-Host "已安装插件到: $target"
}

Write-Host ''
Write-Host '安装完成！请重启 DSHU，左侧栏会出现「Telegram 机器人」。' -ForegroundColor Green
