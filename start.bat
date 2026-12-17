@echo off
setlocal
cd /d "%~dp0" || exit /b 1
set "VC_URL=https://127.0.0.1:5187/"

rem 0 = VendorCheck, 1 = no response, 2 = another HTTP service.
powershell.exe -NoProfile -NonInteractive -Command ^
  "try { $r = Invoke-WebRequest -UseBasicParsing -Uri $env:VC_URL -MaximumRedirection 0 -TimeoutSec 3 -ErrorAction Stop } catch { if ($_.Exception.Response -or [Net.NetworkInformation.IPGlobalProperties]::GetIPGlobalProperties().GetActiveTcpListeners().Port -contains 5187) { exit 2 }; exit 1 };" ^
  "if ($r.StatusCode -eq 200 -and $r.Content.Contains('<title>VendorCheck') -and $r.Content.Contains('/frontend/main.tsx')) { exit 0 }; exit 2"

if errorlevel 2 (
    echo Khong xac nhan duoc VendorCheck tai %VC_URL% - kiem tra cong 5187 va chung chi HTTPS.
    pause
    exit /b 1
)
if not errorlevel 1 (
    echo VendorCheck dang chay. Mo %VC_URL%
    start "" "%VC_URL%"
    exit /b
)

call npm.cmd run dev -- --open
if errorlevel 1 pause
