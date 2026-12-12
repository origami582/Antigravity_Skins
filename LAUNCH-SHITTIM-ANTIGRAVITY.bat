@echo off
setlocal

set "REPO_ROOT=%~dp0"
if "%REPO_ROOT:~-1%"=="\" set "REPO_ROOT=%REPO_ROOT:~0,-1%"

:: 1. Ensure Shittim Chest Rust Daemon is running
if exist "%REPO_ROOT%\target\release\shittim-skin.exe" (
    "%REPO_ROOT%\target\release\shittim-skin.exe" --root "%REPO_ROOT%" start >nul 2>&1
)

:: 2. Locate Antigravity.exe
set "AGY_EXE=%LOCALAPPDATA%\Programs\antigravity\Antigravity.exe"
if not exist "%AGY_EXE%" set "AGY_EXE=%LOCALAPPDATA%\Programs\Antigravity\Antigravity.exe"
if not exist "%AGY_EXE%" set "AGY_EXE=%ProgramFiles%\Antigravity\Antigravity.exe"

if not exist "%AGY_EXE%" (
    echo [!] Could not find Antigravity.exe automatically.
    echo     Please launch Antigravity with: --remote-debugging-port=0
    pause
    exit /b 1
)

echo Launching Antigravity with Shittim Chest (Blue Archive)...
echo Tip: If the theme does not appear, Quit Antigravity from the System Tray first, then run this again!
start "" "%AGY_EXE%" --remote-debugging-port=0
exit /b 0
