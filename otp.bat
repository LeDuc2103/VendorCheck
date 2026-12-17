@echo off
setlocal
cd /d "%~dp0" || exit /b 1
set "PATH=%USERPROFILE%\tools\dotnet;%PATH%"
set "DOTNET_CLI_TELEMETRY_OPTOUT=1"
set "DOTNET_NOLOGO=1"
dotnet build backend -c Release --no-restore -v:q
if errorlevel 1 goto failed
dotnet backend\bin\Release\net10.0\VendorCheck.Api.dll --setup-otp
if errorlevel 1 goto failed
pause
exit /b 0
:failed
echo Chua luu cau hinh OTP. Xem docs\otp.md.
pause
exit /b 1
