param(
    [switch]$NoStartup,
    [switch]$SkipSidecar
)

$ErrorActionPreference = 'Stop'

$ScriptDir = Split-Path -Parent $MyInvocation.MyCommand.Path
$RepoRoot = Split-Path -Parent $ScriptDir
$CargoBin = Join-Path $env:USERPROFILE '.cargo\bin'
if (Test-Path $CargoBin) {
    $env:PATH = "$CargoBin;$env:PATH"
}

$CliExe = Join-Path $RepoRoot 'target\release\shittim-skin.exe'
$DaemonExe = Join-Path $RepoRoot 'target\release\shittim-daemon.exe'

Write-Host "======================================================================" -ForegroundColor Cyan
Write-Host "  Shittim Chest — Blue Archive Skin & Arona Companion Installer" -ForegroundColor Cyan
Write-Host "======================================================================" -ForegroundColor Cyan
Write-Host ""

# 1. Build Rust release binaries if missing
if (-not (Test-Path $CliExe) -or -not (Test-Path $DaemonExe)) {
    $CargoCmd = Get-Command cargo -ErrorAction SilentlyContinue
    if (-not $CargoCmd) {
        Write-Host "[!] Rust (cargo) not found. Install from https://rustup.rs and retry." -ForegroundColor Red
        exit 1
    }
    Write-Host "[1/3] Building Rust release binaries (cargo build --release)..." -ForegroundColor Cyan
    $AsciiTarget = Join-Path $env:LOCALAPPDATA 'shittim-skin-target'
    $env:CARGO_TARGET_DIR = $AsciiTarget
    Push-Location $RepoRoot
    try {
        & $CargoCmd.Source build --release
        if ($LASTEXITCODE -ne 0) { throw "cargo build --release failed." }
        New-Item -ItemType Directory -Force -Path (Join-Path $RepoRoot 'target\release') | Out-Null
        Copy-Item (Join-Path $AsciiTarget 'release\shittim-skin.exe') $CliExe -Force
        Copy-Item (Join-Path $AsciiTarget 'release\shittim-daemon.exe') $DaemonExe -Force
    } finally {
        Pop-Location
    }
} else {
    Write-Host "[1/3] Found compiled Rust binaries." -ForegroundColor Green
}

# 2. Build JS payload & start Rust Daemon
Write-Host "[2/3] Building Shittim Chest payload & starting Rust Daemon..." -ForegroundColor Cyan
& $CliExe --root $RepoRoot build
if ($LASTEXITCODE -ne 0) { throw "shittim-skin build failed." }

$InstallArgs = @('--root', $RepoRoot, 'install')
if ($NoStartup) { $InstallArgs += '--no-startup' }
& $CliExe @InstallArgs
if ($LASTEXITCODE -ne 0) { throw "shittim-skin install failed." }

# 3. Install Official Arona Sidecar Plugin
if (-not $SkipSidecar) {
    $SrcPlugin = Join-Path $RepoRoot 'plugins\shittim-chest'
    if (Test-Path $SrcPlugin) {
        Write-Host "[3/3] Installing Shittim Chest (Arona) Official Sidecar Plugin..." -ForegroundColor Cyan
        $NodeCmd = Get-Command node -ErrorAction SilentlyContinue
        if (-not $NodeCmd) {
            Write-Host "  [!] Node.js not found — skipping Official Sidecar (Overlay + Skin still work 100%)." -ForegroundColor Yellow
        } else {
            $TargetPlugin = Join-Path $env:USERPROFILE '.gemini\config\plugins\shittim-chest'
            New-Item -ItemType Directory -Force -Path $TargetPlugin | Out-Null
            foreach ($item in @('plugin.json', 'assets', 'sidecars')) {
                $src = Join-Path $SrcPlugin $item
                $dst = Join-Path $TargetPlugin $item
                if (Test-Path $src) {
                    if (Test-Path $dst) { Remove-Item $dst -Recurse -Force -ErrorAction SilentlyContinue }
                    Copy-Item $src $dst -Recurse -Force
                }
            }
            $ScPath = Join-Path $TargetPlugin 'sidecars\arona_companion\sidecar.json'
            if (Test-Path $ScPath) {
                $sc = Get-Content $ScPath -Raw -Encoding UTF8 | ConvertFrom-Json
                $sc.command = $NodeCmd.Source
                [System.IO.File]::WriteAllText($ScPath, (($sc | ConvertTo-Json -Depth 10) + "`n"), (New-Object System.Text.UTF8Encoding($false)))
            }
            Write-Host "  Installed Official Sidecar -> $TargetPlugin" -ForegroundColor Green
        }
    }
}

Write-Host ""
Write-Host "=== Current Status ===" -ForegroundColor Cyan
& $CliExe --root $RepoRoot status

Write-Host ""
Write-Host "======================================================================" -ForegroundColor Green
Write-Host "  SHITTIM CHEST INSTALLATION COMPLETE!" -ForegroundColor Green
Write-Host "======================================================================" -ForegroundColor Green
Write-Host "  1. Open or reload Google Antigravity Desktop."
Write-Host "  2. Click 'Shittim Studio' in the left sidebar to change wallpapers/videos."
Write-Host "  3. Click the Model Selector for the Blue Archive Campaign Model Picker!"
Write-Host "  4. Arona Overlay stands on the right and auto-hides whenever you open the Official Sidecar!"
