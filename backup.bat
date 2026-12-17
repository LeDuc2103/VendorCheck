@echo off
setlocal
cd /d "%~dp0" || exit /b 1
set "PATH=%USERPROFILE%\tools\pgsql\bin;%PATH%"
powershell.exe -NoProfile -NonInteractive -File backend\local-db.ps1 start
if errorlevel 1 goto failed
powershell.exe -NoProfile -NonInteractive -File backend\backup.ps1 now
if errorlevel 1 goto failed
powershell.exe -NoProfile -NonInteractive -File backend\backup.ps1 verify
if errorlevel 1 goto failed
echo Backup and isolated restore succeeded. Folder: %LOCALAPPDATA%\VendorCheck\backups
pause
exit /b 0
:failed
echo VendorCheck backup or restore check failed.
pause
exit /b 1
