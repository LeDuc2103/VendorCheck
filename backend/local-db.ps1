# Local development only. Creates a separate cluster outside the Vite web root.
param([ValidateSet('init','start','stop','test','browse')][string]$Action = 'start')
$ErrorActionPreference = 'Stop'
$base = Join-Path $env:LOCALAPPDATA 'VendorCheck'
$data = Join-Path $base 'pgdata'
$port = 55432
$utf8 = [Text.UTF8Encoding]::new($false)

function Start-VendorCheckDatabase {
    if (!(Test-Path -LiteralPath (Join-Path $data 'PG_VERSION'))) { throw 'Run local-db.ps1 init first.' }
    pg_ctl -D $data status -s | Out-Null
    if ($LASTEXITCODE -eq 0) { return }
    if ($LASTEXITCODE -ne 3) { throw 'Cannot determine VendorCheck database status.' }
    pg_ctl -D $data -l (Join-Path $base 'postgres.log') -w start
    if ($LASTEXITCODE -ne 0) { throw 'Cannot start local PostgreSQL. Check the VendorCheck server log.' }
}

if ($Action -eq 'start') { Start-VendorCheckDatabase; return }
if ($Action -eq 'stop') {
    pg_ctl -D $data -m fast -w stop
    if ($LASTEXITCODE -ne 0) { throw 'Cannot stop VendorCheck database.' }
    return
}
. (Join-Path $PSScriptRoot 'credential-files.ps1')
$files = Get-VendorCheckCredentialFiles
if ($Action -eq 'browse') {
    Start-VendorCheckDatabase
    $env:PGPASSFILE = $files.VC_APP_PASSWORD_FILE
    $env:PGOPTIONS = '-c default_transaction_read_only=on'
    $env:PGCLIENTENCODING = 'UTF8'
    $argsDb = @('-X','-w','-h','127.0.0.1','-p',"$port",'-U','vendorcheck_app','-d','vendorcheck','-P','pager=off')
    psql @argsDb -c '\dt public.*'
    if ($LASTEXITCODE -ne 0) { throw 'Cannot list database tables.' }
    Write-Host 'Xem cot bang: \d "Tenants"    Danh sach bang: \dt    Thoat: \q'
    psql @argsDb
    exit $LASTEXITCODE
}
if ($Action -eq 'test') {
    $env:PGPASSFILE = $files.VC_APP_PASSWORD_FILE
    psql -X -w -h 127.0.0.1 -p $port -U vendorcheck_app -d vendorcheck -v ON_ERROR_STOP=1 -f (Join-Path $PSScriptRoot '..\tests\database.sql')
    if ($LASTEXITCODE -ne 0) { throw 'Database test failed.' }
    return
}

if (Test-Path -LiteralPath $base) { throw 'VendorCheck data folder exists. Refusing to overwrite.' }
foreach ($tool in 'initdb','pg_ctl','psql','createdb') {
    Get-Command $tool -CommandType Application -ErrorAction Stop | Out-Null
}
if ([Net.NetworkInformation.IPGlobalProperties]::GetIPGlobalProperties().GetActiveTcpListeners().Port -contains $port) {
    throw 'Port 55432 is already in use.'
}
New-Item -ItemType Directory -Path $base | Out-Null
$acl = Get-Acl -LiteralPath $base
$acl.SetAccessRuleProtection($true,$false)
$acl.AddAccessRule([Security.AccessControl.FileSystemAccessRule]::new(
    [Security.Principal.WindowsIdentity]::GetCurrent().User,'FullControl','ContainerInherit,ObjectInherit','None','Allow'))
Set-Acl -LiteralPath $base -AclObject $acl

function New-VendorCheckSecret {
    $bytes = New-Object byte[] 32
    $rng = [Security.Cryptography.RandomNumberGenerator]::Create()
    try { $rng.GetBytes($bytes) } finally { $rng.Dispose() }
    [Convert]::ToBase64String($bytes)
}

$admin = New-VendorCheckSecret
$owner = New-VendorCheckSecret
$app = New-VendorCheckSecret
$env:PGPASSFILE = $files.VC_ADMIN_PASSWORD_FILE
[IO.File]::WriteAllText($env:PGPASSFILE,$admin,$utf8)
initdb -D $data -U vc_admin --no-locale -E UTF8 --auth=scram-sha-256 "--pwfile=$env:PGPASSFILE"
if ($LASTEXITCODE -ne 0) { throw 'VendorCheck initdb failed.' }
[IO.File]::WriteAllText($env:PGPASSFILE,"127.0.0.1:55432:*:vc_admin:$admin",$utf8)
[IO.File]::WriteAllText(($files.VC_OWNER_PASSWORD_FILE),"127.0.0.1:55432:*:vendorcheck_owner:$owner",$utf8)
[IO.File]::WriteAllText(($files.VC_APP_PASSWORD_FILE),"127.0.0.1:55432:vendorcheck:vendorcheck_app:$app",$utf8)
[IO.File]::AppendAllLines((Join-Path $data 'postgresql.conf'),[string[]]@('',"listen_addresses = '127.0.0.1'","port = $port"),$utf8)
Start-VendorCheckDatabase
$adminArgs = @('-X','-w','-h','127.0.0.1','-p',"$port",'-U','vc_admin','-v','ON_ERROR_STOP=1')
$serverDir = psql @adminArgs -d postgres -Atc 'SHOW data_directory'
if ($LASTEXITCODE -ne 0 -or $serverDir.Replace('/','\') -ne $data) { throw 'Wrong cluster.' }

@"
BEGIN;
CREATE ROLE vendorcheck_owner LOGIN PASSWORD '$owner';
CREATE ROLE vendorcheck_app LOGIN PASSWORD '$app';
COMMIT;
"@ | psql @adminArgs -d postgres -q
if ($LASTEXITCODE -ne 0) { throw 'Role setup failed.' }
createdb -w -h 127.0.0.1 -p $port -U vc_admin -O vendorcheck_owner vendorcheck
if ($LASTEXITCODE -ne 0) { throw 'Cannot create vendorcheck.' }
@"
BEGIN;
REVOKE ALL ON DATABASE vendorcheck FROM PUBLIC;
GRANT CONNECT ON DATABASE vendorcheck TO vendorcheck_app;
REVOKE CREATE ON SCHEMA public FROM PUBLIC;
GRANT USAGE ON SCHEMA public TO vendorcheck_app;
COMMIT;
"@ | psql @adminArgs -d vendorcheck
if ($LASTEXITCODE -ne 0) { throw 'Cannot configure database permissions.' }
psql @adminArgs -d vendorcheck -c 'SELECT current_database(), inet_server_addr(), inet_server_port()'
if ($LASTEXITCODE -ne 0) { throw 'Local database check failed.' }
