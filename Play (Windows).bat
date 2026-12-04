@echo off
rem One-click launcher for Windows: double-click this file.
rem Works from inside the game folder, or from anywhere else (it then downloads
rem the game into a folder called RTSgame2 next to this file the first time).
setlocal
title RTS 2D
cd /d "%~dp0"

where node >nul 2>nul
if errorlevel 1 (
  echo Node.js is not installed. Opening the download page...
  echo Install the "LTS" version with the default options, then double-click this file again.
  start https://nodejs.org
  pause
  exit /b 1
)
where git >nul 2>nul
if errorlevel 1 (
  echo Git is not installed. Opening the download page...
  echo Install it with the default options, then double-click this file again.
  start https://git-scm.com/download/win
  pause
  exit /b 1
)

if exist "package.json" goto run
if not exist "RTSgame2\package.json" (
  echo Downloading the game for the first time...
  git clone https://github.com/Volatella/RTSgame2.git
  if errorlevel 1 (
    echo The download failed. Check your internet connection and GitHub login, then try again.
    pause
    exit /b 1
  )
)
cd RTSgame2

:run
rem First run: put an "RTS 2D" shortcut on the desktop that starts this launcher.
powershell -NoProfile -ExecutionPolicy Bypass -Command "$d=[Environment]::GetFolderPath('Desktop'); $p=Join-Path $d 'RTS 2D.lnk'; if (-not (Test-Path $p)) { $s=(New-Object -ComObject WScript.Shell).CreateShortcut($p); $s.TargetPath='%~f0'; $s.WorkingDirectory='%~dp0'; $s.Save(); Write-Host 'Made an RTS 2D shortcut on your desktop: double-click it to play.' }"
echo.
echo Starting the game. Your browser will open. Close this window to stop the game.
echo.
call npm run play
pause
