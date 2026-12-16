@echo off
setlocal
cd /d "%~dp0"
echo Building VEXORA Launcher (Electron, Windows x64)...
where node >nul 2>nul
if errorlevel 1 (
  echo Node.js not found. Install the LTS version from https://nodejs.org and run this file again.
  pause
  exit /b 1
)
call npm install
if errorlevel 1 goto failed
call npm run dist
if errorlevel 1 goto failed
echo.
echo Done. Your launcher is dist\VexoraLauncher-Setup.exe
start "" "%~dp0dist"
pause
exit /b 0
:failed
echo.
echo Build failed. Copy the full error output and send it over.
pause
exit /b 1
