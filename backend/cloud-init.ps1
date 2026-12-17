# Local Windows helper to manage the Vercel/Neon cloud database safely.
param([switch]$Migrate, [switch]$InitAdmin, [switch]$ShowAdmin)
$ErrorActionPreference = 'Stop'
$env:Path = "$env:USERPROFILE\tools\dotnet;$env:USERPROFILE\tools\pgsql\bin;C:\Users\Tuc.Le\AppData\Roaming\npm;$env:Path"
$env:DOTNET_ROOT = Split-Path -Parent (Get-Command dotnet.exe).Source
$root = Split-Path -Parent $PSScriptRoot
$envLocal = Join-Path $root '.env.local'
$adminFile = Join-Path (Join-Path $env:LOCALAPPDATA 'VendorCheck') 'cloud-first-admin.dpapi'

function Get-EnvValue([string]$key) {
    if (!(Test-Path -LiteralPath $envLocal)) { throw 'Missing .env.local. Run vercel env pull .env.local --yes first.' }
    $line = Get-Content -LiteralPath $envLocal | Where-Object { $_ -match "^$key=" } | Select-Object -First 1
    if (!$line) { return $null }
    return ($line -replace "^$key=",'' -replace '^"|"$','').Trim()
}

if ($Migrate) {
    $unpooled = Get-EnvValue 'DATABASE_URL_UNPOOLED'
    if (!$unpooled) { $unpooled = Get-EnvValue 'DATABASE_URL' }
    if (!$unpooled) { throw 'Missing DATABASE_URL_UNPOOLED in .env.local.' }
    dotnet build (Join-Path $root 'backend\VendorCheck.Api.csproj') -c Release --no-restore --nologo
    if ($LASTEXITCODE -ne 0) { throw 'Build failed.' }
    $sqlLines = dotnet ef migrations script --idempotent --project (Join-Path $root 'backend') --configuration Release --no-build
    if ($LASTEXITCODE -ne 0) { throw 'Migration script generation failed.' }
    $sql = ($sqlLines -join "`n")
    $guardPattern = "IF current_database\(\) <> 'vendorcheck' OR current_user <> 'vendorcheck_owner'\s+OR current_schema <> 'public' OR inet_server_port\(\) <> 55432 THEN"
    $sql = [regex]::Replace($sql, $guardPattern, "IF current_schema <> 'public' THEN")
    $sql | psql $unpooled -X -q -v ON_ERROR_STOP=1
    if ($LASTEXITCODE -ne 0) { throw 'Cloud migration failed.' }
    Write-Host 'Cloud migrations are up to date.'
    return
}

if ($InitAdmin) {
    if (Test-Path -LiteralPath $adminFile) { throw 'Cloud initial admin file already exists.' }
    $unpooled = Get-EnvValue 'DATABASE_URL_UNPOOLED'
    if (!$unpooled) { $unpooled = Get-EnvValue 'DATABASE_URL' }
    if (!$unpooled) { throw 'Missing DATABASE_URL_UNPOOLED in .env.local.' }
    $bytes = New-Object byte[] 24
    $rng = [Security.Cryptography.RandomNumberGenerator]::Create()
    try { $rng.GetBytes($bytes) } finally { $rng.Dispose() }
    $password = [Convert]::ToBase64String($bytes)
    $protected = ConvertFrom-SecureString (ConvertTo-SecureString $password -AsPlainText -Force)
    [IO.Directory]::CreateDirectory((Split-Path -Parent $adminFile)) | Out-Null
    $stream = [IO.File]::Open($adminFile, 'CreateNew', 'Write', 'None')
    try {
        $buffer = [Text.Encoding]::ASCII.GetBytes($protected)
        $stream.Write($buffer, 0, $buffer.Length)
    } finally { $stream.Dispose() }
    $env:VC_MIGRATE_DATABASE_URL = $unpooled
    try {
        $password | dotnet (Join-Path $PSScriptRoot 'bin\Release\net10.0\VendorCheck.Api.dll') --init-admin
        if ($LASTEXITCODE -ne 0) {
            Remove-Item -LiteralPath $adminFile -Force -ErrorAction SilentlyContinue
            throw 'Cloud admin initialization failed.'
        }
    } finally {
        $env:VC_MIGRATE_DATABASE_URL = $null
    }
    Write-Host 'Cloud admin provisioned. Run backend/cloud-init.ps1 -ShowAdmin on this Windows account to view the temporary password.'
    return
}

if ($ShowAdmin) {
    if (!(Test-Path -LiteralPath $adminFile)) { Write-Host 'No cloud initial admin password available.'; return }
    $appUrl = Get-EnvValue 'VC_APP_DATABASE_URL'
    if (!$appUrl) { $appUrl = Get-EnvValue 'DATABASE_URL' }
    $pending = @"
BEGIN READ ONLY;
SET LOCAL vendorcheck.auth_email = 'admin@vendorcheck.local';
SELECT count(*) FROM "Users" WHERE "Role"='Admin' AND "MustChangePassword" AND NOT "IsBlocked";
ROLLBACK;
"@ | psql $appUrl -X -qAt -v ON_ERROR_STOP=1
    if ($LASTEXITCODE -ne 0) { throw 'Cannot check cloud admin status.' }
    if ($pending -ne '1') {
        Write-Host 'The cloud temporary password is no longer active. Sign in with your rotated admin password.'
        return
    }
    $secure = ConvertTo-SecureString ([IO.File]::ReadAllText($adminFile))
    $cred = [PSCredential]::new('admin@vendorcheck.local', $secure)
    Write-Host 'Sign in on your Vercel URL and change this temporary password on first login:'
    Write-Host $cred.UserName
    Write-Host $cred.GetNetworkCredential().Password
    return
}

Write-Host 'Usage: backend/cloud-init.ps1 -Migrate | -InitAdmin | -ShowAdmin'
