$ErrorActionPreference = 'Continue'

$ScriptDir = Split-Path -Parent $MyInvocation.MyCommand.Path
$RepoRoot = Split-Path -Parent $ScriptDir
$CliExe = Join-Path $RepoRoot 'target\release\shittim-skin.exe'

Write-Host "======================================================================" -ForegroundColor Yellow
Write-Host "  Shittim Chest — Clean Uninstaller" -ForegroundColor Yellow
Write-Host "======================================================================" -ForegroundColor Yellow

if (Test-Path $CliExe) {
    & $CliExe --root $RepoRoot uninstall
}

$TargetPlugin = Join-Path $env:USERPROFILE '.gemini\config\plugins\shittim-chest'
if (Test-Path $TargetPlugin) {
    Remove-Item $TargetPlugin -Recurse -Force -ErrorAction SilentlyContinue
    Write-Host "[shittim] Removed Official Sidecar Plugin from $TargetPlugin" -ForegroundColor Green
}

Write-Host ""
Write-Host "Clean uninstall complete! Antigravity is restored to stock state." -ForegroundColor Green
