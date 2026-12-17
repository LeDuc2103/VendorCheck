@echo off
setlocal
cd /d "%~dp0" || exit /b 1
powershell.exe -NoProfile -File backend\admin.ps1
pause
cls
