$ErrorActionPreference = 'Stop'
Set-Location -LiteralPath (Split-Path -Parent $PSScriptRoot)
$env:Path = "$env:USERPROFILE\tools\dotnet;$env:USERPROFILE\tools\pgsql\bin;$env:Path"
$env:DOTNET_ROOT = Split-Path -Parent (Get-Command dotnet.exe).Source
$env:DOTNET_CLI_TELEMETRY_OPTOUT = '1'
if ([Net.NetworkInformation.IPGlobalProperties]::GetIPGlobalProperties().GetActiveTcpListeners().Port -contains 5191) { throw 'Test port 5191 is in use.' }
$base = Join-Path $env:LOCALAPPDATA 'VendorCheck'
. (Join-Path $PSScriptRoot '..\backend\credential-files.ps1')
$files = Get-VendorCheckCredentialFiles
$name = 'vendorcheck_test_' + [guid]::NewGuid().ToString('N')
$pass = Join-Path $base "$name.pgpass"
if (Test-Path -LiteralPath $pass) { throw 'Existing fixture' }
$env:VC_TEST_DATABASE = $name
$env:CRON_SECRET = [guid]::NewGuid().ToString('N')
$env:VC_SEPAY_HMAC_SECRET = [guid]::NewGuid().ToString('N')
$env:VC_SEPAY_API_TOKEN = [guid]::NewGuid().ToString('N')
$env:VC_SEPAY_ENABLED = '1'
$env:VC_SEPAY_ACCOUNT = '0000000000'
$env:VC_SEPAY_BANK = 'DemoBank'
$env:VC_SEPAY_BIN = '000000'
$env:VC_SEPAY_HOLDER = 'TEST ONLY'
$env:PGPASSFILE = $files.VC_ADMIN_PASSWORD_FILE
$pg = @('-w','-h','127.0.0.1','-p','55432','-U','vc_admin')
$server = $null
dotnet build backend -c Release --no-restore --nologo
if ($LASTEXITCODE) { throw 'Build failed' }
createdb @pg -O vendorcheck_owner $name
if ($LASTEXITCODE) { throw 'Test database not created' }
try {
    [IO.File]::WriteAllText($pass,[IO.File]::ReadAllText(($files.VC_APP_PASSWORD_FILE)).Replace(':vendorcheck:',":$name" + ':'),[Text.Encoding]::ASCII)
    # Keep the exact-database guard in the isolated copy of the migration script.
    $sql = dotnet ef migrations script --project backend --configuration Release --no-build
    if ($LASTEXITCODE -or $name -notmatch '^vendorcheck_test_[a-f0-9]{32}$') { throw 'Invalid fixture migration' }
    $env:PGPASSFILE = $files.VC_OWNER_PASSWORD_FILE
    ($sql -join "`n").Replace("current_database() <> 'vendorcheck'","current_database() <> '$name'") |
        psql -X -w -q -h 127.0.0.1 -p 55432 -U vendorcheck_owner -d $name -v ON_ERROR_STOP=1
    if ($LASTEXITCODE) { throw 'Test migration failed' }
    $env:PGPASSFILE = $pass
    $checks = [IO.File]::ReadAllText((Join-Path $PSScriptRoot 'database.sql'))
    $checks.Replace("current_database() <> 'vendorcheck'","current_database() <> '$name'") |
        psql -X -w -q -h 127.0.0.1 -p 55432 -U vendorcheck_app -d $name -v ON_ERROR_STOP=1
    if ($LASTEXITCODE) { throw 'Database isolation tests failed' }
    $env:PGPASSFILE = $files.VC_OWNER_PASSWORD_FILE
    $env:Logging__LogLevel__Default='Critical'
    $server = Start-Process -FilePath (Get-Command dotnet.exe).Source -ArgumentList 'backend\bin\Release\net10.0\VendorCheck.Api.dll' -WindowStyle Hidden -PassThru
    for ($i=0; $i -lt 50; $i++) {
        if ($server.HasExited) { throw 'Test API stopped' }
        try {
            if ((Invoke-RestMethod 'https://127.0.0.1:5191/api/health/database' -TimeoutSec 2).status -eq 'ok') { break }
        } catch { Start-Sleep -Milliseconds 150 }
    }
    if ($i -eq 50) { throw 'No test API' }
    node --use-system-ca --test --test-isolation=none tests/backend.test.ts
    if ($LASTEXITCODE) { throw 'API tests failed' }
    & (Join-Path $PSScriptRoot 'admin-recovery.ps1')
} finally {
    if ($server -and !$server.HasExited) { $server.Kill(); $server.WaitForExit() }
    if ($name -notmatch '^vendorcheck_test_[a-f0-9]{32}$') { throw 'Unexpected database' }
    $env:PGPASSFILE = $files.VC_ADMIN_PASSWORD_FILE
    dropdb @pg $name
    if ($LASTEXITCODE) { throw 'Test cleanup failed' }
    if (Test-Path -LiteralPath $pass) { Remove-Item -LiteralPath $pass }
}
