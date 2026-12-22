@echo off
setlocal
cd /d "%~dp0"
where node >nul 2>nul
if errorlevel 1 (
  echo Node.js 20 or later is required.
  echo Download it from https://nodejs.org/
  pause
  exit /b 1
)
start "" http://127.0.0.1:4173
node server/index.mjs
pause
