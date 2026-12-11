@echo off
setlocal
cd /d "%~dp0"
title Xingjian Travel
curl.exe --noproxy "*" -fsS --max-time 2 http://127.0.0.1:8765/api/overview >nul 2>nul
if not errorlevel 1 (
    start "" "http://127.0.0.1:8765/"
    exit /b 0
)
if not exist ".venv\Scripts\python.exe" (
    echo Run the setup steps in README.md first.
    pause
    exit /b 1
)
".venv\Scripts\python.exe" -X utf8 -u server.py --open
if errorlevel 1 pause
