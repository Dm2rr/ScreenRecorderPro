@echo off
chcp 65001 >nul
cd /d "%~dp0"
echo Screen Recorder Pro 2.1 - Windows Installer Build
npm ci
if errorlevel 1 (echo npm ci failed.& pause & exit /b 1)
npm run check
if errorlevel 1 (echo Source check failed.& pause & exit /b 1)
npm run build
if errorlevel 1 (echo Installer build failed.& pause & exit /b 1)
echo Installer output is in the release folder.
pause
