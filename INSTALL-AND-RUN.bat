@echo off
chcp 65001 >nul
cd /d "%~dp0"
echo Screen Recorder Pro 2.1 - Development Setup
echo Installing dependencies...
npm ci
if errorlevel 1 (echo Dependency installation failed.& pause & exit /b 1)
npm start
