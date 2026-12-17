@echo off
setlocal
cd /d "%~dp0" || exit /b 1
set "PATH=%USERPROFILE%\tools\pgsql\bin;%PATH%"
chcp 65001 >nul
powershell.exe -NoProfile -File backend\local-db.ps1 browse
if not errorlevel 1 exit /b 0
echo Khong mo duoc PostgreSQL cua VendorCheck.
pause
exit /b 1
