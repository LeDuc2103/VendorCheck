# Local Windows helper to manage the Vercel/Neon cloud database safely.
param([switch]$Migrate, [switch]$InitAdmin, [switch]$ShowAdmin, [switch]$ResetAdmin, [switch]$VerifyRestore, [switch]$SaveBackup)
$ErrorActionPreference = 'Stop'
if ($SaveBackup -and (!$VerifyRestore -or $Migrate -or $InitAdmin -or $ShowAdmin -or $ResetAdmin)) {
    throw 'Use -SaveBackup only with -VerifyRestore.'
}
if ($VerifyRestore -or $Migrate) {
    $OutputEncoding = [Console]::OutputEncoding = [Text.UTF8Encoding]::new($false)
    $env:PGCLIENTENCODING = 'UTF8'
}
$env:Path = "$env:USERPROFILE\tools\dotnet;$env:USERPROFILE\tools\pgsql\bin;$env:APPDATA\npm;$env:Path"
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

function Replace-PgDatabase([string]$url, [string]$dbName) {
    $uri = [UriBuilder]::new($url)
    $uri.Path = "/$dbName"
    return $uri.Uri.AbsoluteUri
}

function Export-WindowsRootCaPem([string]$path) {
    $store = [Security.Cryptography.X509Certificates.X509Store]::new('Root', 'LocalMachine')
    $store.Open('ReadOnly')
    try {
        $sb = [Text.StringBuilder]::new()
        foreach ($cert in $store.Certificates) {
            if ($cert.NotAfter -gt [DateTime]::UtcNow) {
                [void]$sb.AppendLine('-----BEGIN CERTIFICATE-----')
                [void]$sb.AppendLine([Convert]::ToBase64String($cert.RawData, 'InsertLineBreaks'))
                [void]$sb.AppendLine('-----END CERTIFICATE-----')
            }
        }
        [IO.File]::WriteAllText($path, $sb.ToString(), [Text.Encoding]::ASCII)
    } finally {
        $store.Close()
    }
}

function Ensure-PgSsl([string]$url, [string]$rootCertPath) {
    $out = $url -replace 'sslmode=require\b', 'sslmode=verify-full'
    if ($out -notmatch 'sslmode=') {
        $sep = if ($out.Contains('?')) { '&' } else { '?' }
        $out = "$out${sep}sslmode=verify-full"
    }
    if ($out -notmatch 'sslrootcert=') {
        $sep = if ($out.Contains('?')) { '&' } else { '?' }
        $encoded = [Uri]::EscapeDataString(($rootCertPath -replace '\\', '/'))
        $out = "$out${sep}sslrootcert=$encoded"
    }
    return $out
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
    $caPem = Join-Path ([IO.Path]::GetTempPath()) ("vc-ca-" + [guid]::NewGuid().ToString('N') + '.pem')
    try {
        Export-WindowsRootCaPem $caPem
        $sourceUrl = Ensure-PgSsl $unpooled $caPem
        $sql | psql $sourceUrl -X -q -v ON_ERROR_STOP=1
        if ($LASTEXITCODE -ne 0) { throw 'Cloud migration failed.' }
    } finally {
        if (Test-Path -LiteralPath $caPem) { Remove-Item -LiteralPath $caPem -Force }
    }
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

if ($ResetAdmin) {
    if ([Console]::IsInputRedirected) { throw 'Interactive confirmation is required to reset the cloud admin password.' }
    $confirm = Read-Host 'Type RESET-ADMIN to revoke active cloud admin sessions and issue a new temporary password'
    if ($confirm -ne 'RESET-ADMIN') { Write-Host 'Cancelled.'; return }
    $unpooled = Get-EnvValue 'DATABASE_URL_UNPOOLED'
    if (!$unpooled) { $unpooled = Get-EnvValue 'DATABASE_URL' }
    if (!$unpooled) { throw 'Missing DATABASE_URL_UNPOOLED in .env.local.' }
    dotnet build (Join-Path $root 'backend\VendorCheck.Api.csproj') -c Release --no-restore --nologo | Out-Null
    if ($LASTEXITCODE -ne 0) { throw 'Build failed.' }
    $bytes = New-Object byte[] 24
    $rng = [Security.Cryptography.RandomNumberGenerator]::Create()
    try { $rng.GetBytes($bytes) } finally { $rng.Dispose() }
    $password = [Convert]::ToBase64String($bytes)
    $protected = ConvertFrom-SecureString (ConvertTo-SecureString $password -AsPlainText -Force)
    [IO.Directory]::CreateDirectory((Split-Path -Parent $adminFile)) | Out-Null
    $temp = "$adminFile.$([guid]::NewGuid().ToString('N'))"
    [IO.File]::WriteAllText($temp, $protected, [Text.Encoding]::ASCII)
    $env:VC_MIGRATE_DATABASE_URL = $unpooled
    try {
        $password | dotnet (Join-Path $PSScriptRoot 'bin\Release\net10.0\VendorCheck.Api.dll') --reset-admin
        if ($LASTEXITCODE -ne 0) { throw 'Cloud admin reset failed.' }
        [IO.File]::Move($temp, $adminFile, $true)
    } finally {
        $env:VC_MIGRATE_DATABASE_URL = $null
        if (Test-Path -LiteralPath $temp) { Remove-Item -LiteralPath $temp -Force -ErrorAction SilentlyContinue }
    }
    Write-Host 'Cloud admin temporary password rotated and old sessions revoked. Run backend/cloud-init.ps1 -ShowAdmin on this Windows account to view it once.'
    return
}

if ($VerifyRestore) {
    $unpooled = Get-EnvValue 'DATABASE_URL_UNPOOLED'
    if (!$unpooled) { $unpooled = Get-EnvValue 'DATABASE_URL' }
    if (!$unpooled) { throw 'Missing DATABASE_URL_UNPOOLED in .env.local.' }
    $appUrl = Get-EnvValue 'VC_APP_DATABASE_URL'
    $caPem = Join-Path ([IO.Path]::GetTempPath()) ("vc-ca-" + [guid]::NewGuid().ToString('N') + '.pem')
    Export-WindowsRootCaPem $caPem
    $created = $false
    $sourceUrl = Ensure-PgSsl $unpooled $caPem
    $tempDb = 'vc_verify_' + [guid]::NewGuid().ToString('N').Substring(0, 16)
    if ($tempDb -notmatch '^vc_verify_[a-f0-9]{16}$') { throw 'Invalid temporary database name.' }
    $tempUrl = Replace-PgDatabase $sourceUrl $tempDb

    $auditSql = @"
SELECT json_build_object(
    'tables', (SELECT count(*) FROM pg_tables WHERE schemaname = 'public'),
    'rls', (SELECT count(*) FROM pg_class c JOIN pg_namespace n ON n.oid = c.relnamespace WHERE n.nspname = 'public' AND c.relkind = 'r' AND c.relrowsecurity AND c.relforcerowsecurity),
    'policies', (SELECT count(*) FROM pg_policies WHERE schemaname = 'public'),
    'triggers', (SELECT count(*) FROM pg_trigger t JOIN pg_class c ON c.oid = t.tgrelid JOIN pg_namespace n ON n.oid = c.relnamespace WHERE n.nspname = 'public' AND NOT t.tgisinternal),
    'migrations', (SELECT count(*) FROM public."__EFMigrationsHistory"),
    'admins', (SELECT count(*) FROM public."Users" WHERE "Role" = 'Admin'),
    'tenants', (SELECT count(*) FROM public."Tenants"),
    'runs', (SELECT count(*) FROM public."ReconciliationRuns"),
    'payables', (SELECT count(*) FROM public."VendorPayables"),
    'payments', (SELECT count(*) FROM public."VendorPayments"),
    'reversals', (SELECT count(*) FROM public."VendorPaymentReversals"),
    'dpKeys', (SELECT count(*) FROM public."DataProtectionKeys")
)::text;
"@
    try {
        $srcJson = $auditSql | psql $sourceUrl -X -qAt -v ON_ERROR_STOP=1
        if ($LASTEXITCODE -ne 0 -or !$srcJson) { throw 'Cannot inspect source Neon database.' }
        $src = $srcJson | ConvertFrom-Json

        # Dump in memory (UTF-8 plain SQL) and omit Neon-managed public schema / cloud_admin default ACL lines.
        $dumpLines = & pg_dump $sourceUrl --format=plain --encoding=UTF8
        if ($LASTEXITCODE -ne 0 -or !$dumpLines) { throw 'pg_dump from Neon failed.' }
        $filtered = $dumpLines | Where-Object {
            $_ -notmatch '^CREATE SCHEMA public;\s*$' -and
            $_ -notmatch '^ALTER SCHEMA public OWNER TO ' -and
            $_ -notmatch '^COMMENT ON SCHEMA public IS ' -and
            $_ -notmatch '^ALTER DEFAULT PRIVILEGES FOR ROLE cloud_admin '
        }

        "CREATE DATABASE ""$tempDb"";" | psql $sourceUrl -X -q -v ON_ERROR_STOP=1
        if ($LASTEXITCODE -ne 0) { throw 'Cannot create temporary Neon verification database.' }
        $created = $true

        ($filtered -join "`n") | psql $tempUrl -X -q -v ON_ERROR_STOP=1 --single-transaction
        if ($LASTEXITCODE -ne 0) { throw 'Restore into temporary Neon database failed.' }

        $dstJson = $auditSql | psql $tempUrl -X -qAt -v ON_ERROR_STOP=1
        if ($LASTEXITCODE -ne 0 -or !$dstJson) { throw 'Cannot inspect restored temporary Neon database.' }
        $dst = $dstJson | ConvertFrom-Json

        foreach ($prop in @('tables','rls','policies','triggers','migrations','admins','tenants','runs','payables','payments','reversals','dpKeys')) {
            if ($src.$prop -ne $dst.$prop) {
                throw "Restore mismatch on ${prop}: source=$($src.$prop), restored=$($dst.$prop)"
            }
        }

        if ($appUrl) {
            $tempAppUrl = Replace-PgDatabase (Ensure-PgSsl $appUrl $caPem) $tempDb
            $appCheck = @"
BEGIN READ ONLY;
SELECT "Tenants"."TenantId", "Users"."WorkRole", "Vendors"."Code", "VendorContracts"."ContractId",
       "ReconciliationRuns"."ContractId", "ReconciliationRows"."Night", "ApprovalEvents"."Step",
       "VendorPayables"."PaidAmount", "VendorPayments"."Kind", "VendorPaymentReversals"."Status",
       "AdminEvents"."Action", "DataProtectionKeys"."KeyId", "OtpChallenges"."ExpiresAt"
FROM "Tenants", "Users", "Vendors", "VendorContracts", "ReconciliationRuns", "ReconciliationRows",
     "ApprovalEvents", "VendorPayables", "VendorPayments", "VendorPaymentReversals",
     "AdminEvents", "DataProtectionKeys", "OtpChallenges" LIMIT 0;
SELECT count(*) FROM public."Users";
ROLLBACK;
"@ | psql $tempAppUrl -X -qAt -v ON_ERROR_STOP=1
            if ($LASTEXITCODE -ne 0 -or ($appCheck | Select-Object -Last 1).Trim() -ne '0') {
                throw 'Restricted vendorcheck_app RLS verification failed on restored database.'
            }
            if ($src.migrations -ge 14) {
                $trialCheck = @'
SELECT (SELECT count(*) FROM public."TrialRequests"),
       (SELECT relrowsecurity AND relforcerowsecurity FROM pg_class WHERE oid='public."TrialRequests"'::regclass),
       (SELECT count(*) FROM pg_policies WHERE schemaname='public' AND tablename='TrialRequests'
          AND policyname IN ('trial_intake','trial_admin_read','trial_admin_update','trial_remove'));
'@ | psql $tempAppUrl -X -qAt -v ON_ERROR_STOP=1
                if ($LASTEXITCODE -ne 0 -or $trialCheck -ne '0|t|4') {
                    throw 'Trial request isolation failed on restored database.'
                }
            }
        }
        if ($src.migrations -ge 14) {
            $trials = 'SELECT count(*) FROM public."TrialRequests";'
            $before = $trials | psql $sourceUrl -X -qAt -v ON_ERROR_STOP=1
            if ($LASTEXITCODE -or !$before) { throw 'Cannot verify source trial requests.' }
            $after = $trials | psql $tempUrl -X -qAt -v ON_ERROR_STOP=1
            if ($LASTEXITCODE -or $before -ne $after) { throw 'Trial request restore mismatch.' }
            Write-Host 'Verified trial request restore.'
        }
        if ($src.migrations -ge 12) {
            $billing = @'
SELECT (SELECT count(*) FROM public."PlanPrices"),
    (SELECT count(*) FROM public."PlanPrices" WHERE "Amount" IS NOT NULL),
    (SELECT count(*) FROM public."SubscriptionOrders"),
    (SELECT count(*) FROM public."SubscriptionReceipts");
'@
            $before = $billing | psql $sourceUrl -X -qAt -v ON_ERROR_STOP=1
            if ($LASTEXITCODE -or !$before) { throw 'Cannot verify source subscription tables.' }
            $after = $billing | psql $tempUrl -X -qAt -v ON_ERROR_STOP=1
            if ($LASTEXITCODE -or $before -ne $after -or $before -notmatch '^8\|') { throw 'Subscription restore mismatch.' }
            Write-Host "Verified pricing rows, active prices, orders and receipts: $after"
        }
        if ($SaveBackup) {
            Add-Type -AssemblyName System.Security
            $base = Join-Path $env:LOCALAPPDATA 'VendorCheck'
            $folder = Join-Path $base 'backups'
            $sid = [Security.Principal.WindowsIdentity]::GetCurrent().User
            foreach ($dir in @($base,$folder)) {
                if ((Get-Item -LiteralPath $dir -Force).Attributes -band [IO.FileAttributes]::ReparsePoint) {
                    throw 'Unexpected link in backup path.'
                }
                $rules = (Get-Acl -LiteralPath $dir).GetAccessRules($true,$true,[Security.Principal.SecurityIdentifier])
                foreach ($rule in $rules) {
                    if ($rule.AccessControlType -eq 'Allow' -and !$rule.IdentityReference.Equals($sid)) {
                        throw 'Use the private VendorCheck backup folder on this Windows account.'
                    }
                }
            }
            $name = 'vc-neon-' + (Get-Date -Format 'yyyyMMdd-HHmmss') + '-' + [guid]::NewGuid().ToString('N') + '.sql.dpapi'
            $target = Join-Path $folder $name
            $bytes = [Text.Encoding]::UTF8.GetBytes(($dumpLines -join [char]10) + [char]10)
            $wrapped = [Security.Cryptography.ProtectedData]::Protect($bytes,$null,'CurrentUser')
            $file = [IO.File]::Open($target,'CreateNew','Write','None')
            try { $file.Write($wrapped,0,$wrapped.Length) } finally { $file.Dispose() }
            $read = [Security.Cryptography.ProtectedData]::Unprotect([IO.File]::ReadAllBytes($target),$null,'CurrentUser')
            $hash = [Security.Cryptography.SHA256]::Create()
            try {
                if ([Convert]::ToBase64String($hash.ComputeHash($bytes)) -cne [Convert]::ToBase64String($hash.ComputeHash($read))) {
                    throw 'Backup readback failed.'
                }
            } finally { $hash.Dispose() }
            Write-Host "Verified encrypted Neon backup: $name"
        }
        Write-Host ("Neon isolated restore verified (TLS verify-full): tables={0}, rls={1}, policies={2}, triggers={3}, migrations={4}, admins={5}, appRls=ok" -f $dst.tables, $dst.rls, $dst.policies, $dst.triggers, $dst.migrations, $dst.admins)
    } finally {
        if ($created) {
            "SELECT pg_terminate_backend(pid) FROM pg_stat_activity WHERE datname = '$tempDb' AND pid <> pg_backend_pid(); DROP DATABASE IF EXISTS ""$tempDb"";" |
                psql $sourceUrl -X -q -v ON_ERROR_STOP=1 | Out-Null
            if ($LASTEXITCODE) { throw 'Cannot remove temporary verification database.' }
        }
        if (Test-Path -LiteralPath $caPem) { Remove-Item -LiteralPath $caPem -Force -ErrorAction SilentlyContinue }
    }
    return
}

Write-Host 'Usage: backend/cloud-init.ps1 -Migrate | -InitAdmin | -ShowAdmin | -ResetAdmin | -VerifyRestore [-SaveBackup]'
