@echo off
title Pixa - Uninstall
echo.
echo   Removing Pixa (Desktop Edition)...
echo.
powershell -NoProfile -ExecutionPolicy Bypass -File "%~dp0uninstall-helper.ps1"
if errorlevel 1 (
  echo.
  pause
  exit /b 1
)
echo.
timeout /t 4 >nul
exit /b 0
