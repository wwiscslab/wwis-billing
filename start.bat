@echo off
setlocal
title Wisdom Wealth International School - Billing System
cd /d "%~dp0"

set "PYCMD=python"
where python >nul 2>nul
if errorlevel 1 (
  where py >nul 2>nul
  if errorlevel 1 goto :direct
  set "PYCMD=py"
)

echo Starting the WWIS billing app...
start "WWIS Billing Server - keep this window open" /min %PYCMD% -m http.server 5180 --bind 127.0.0.1
timeout /t 2 /nobreak >nul
start "" "http://127.0.0.1:5180/"
exit /b 0

:direct
echo Python was not found on this computer.
echo Opening the single-file version instead. For the best experience, install
echo Python from python.org and run this file again.
start "" "WWIS-Billing-System.html"
pause
exit /b 0
