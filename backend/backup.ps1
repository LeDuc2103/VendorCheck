# Windows PowerShell 5.1, VendorCheck local PostgreSQL 18 only.
param(
    [ValidateSet('daily','now','verify','recover')][string]$Action = 'now',
    [string]$Archive
)
$ErrorActionPreference = 'Stop'
if ($env:VC_TEST_DATABASE) { throw 'Backups are disabled in the API test environment.' }
$base = Join-Path $env:LOCALAPPDATA 'VendorCheck'
$folder = Join-Path $base 'backups'
$env:Path = "$env:USERPROFILE\tools\pgsql\bin;$env:Path"
. (Join-Path $PSScriptRoot 'credential-files.ps1')
$files = Get-VendorCheckCredentialFiles
$env:PGPASSFILE = $files.VC_ADMIN_PASSWORD_FILE
$env:PGPASSWORD = $env:PGSERVICE = $env:PGHOSTADDR = $env:PGOPTIONS = $null
$pg = @('-w','-h','127.0.0.1','-p','55432','-U','vc_admin')
$pattern = '^vc-(daily|now)-\d{8}-\d{6}-[0-9a-f]{12}\.dpapi$'
$limit = 256MB
Add-Type -AssemblyName System.Security

function Assert-PrivateDirectory([string]$Path) {
    if ((Get-Item -LiteralPath $Path -Force).Attributes -band [IO.FileAttributes]::ReparsePoint) {
        throw 'Unexpected link in backup path.'
    }
    $sid = [Security.Principal.WindowsIdentity]::GetCurrent().User
    $rules = (Get-Acl -LiteralPath $Path).GetAccessRules($true,$true,[Security.Principal.SecurityIdentifier])
    foreach ($rule in $rules) {
        if ($rule.AccessControlType -eq 'Allow' -and !$rule.IdentityReference.Equals($sid)) {
            throw 'VendorCheck data folder must be private to the current Windows user.'
        }
    }
}

function Get-Archives {
    Get-ChildItem -LiteralPath $folder -File | Where-Object {
        $_.Name -cmatch $pattern -and !($_.Attributes -band [IO.FileAttributes]::ReparsePoint)
    } | Sort-Object LastWriteTimeUtc -Descending
}

# Use binary streams. Windows PowerShell pipelines would re-encode the custom dump as text.
function Invoke-ArchiveTool([string]$Tool, [string]$Options, [byte[]]$Bytes) {
    $p = [Diagnostics.Process]::new()
    $p.StartInfo.FileName = (Get-Command "$Tool.exe" -CommandType Application | Select-Object -First 1).Source
    $p.StartInfo.Arguments = $Options
    $p.StartInfo.UseShellExecute = $false
    $p.StartInfo.CreateNoWindow = $true
    $p.StartInfo.RedirectStandardError = $true
    $p.StartInfo.RedirectStandardInput = $Tool -eq 'pg_restore'
    $p.StartInfo.RedirectStandardOutput = $Tool -eq 'pg_dump'
    $result = [IO.MemoryStream]::new()
    try {
        if (!$p.Start()) { throw "Could not start $Tool" }
        $errors = $p.StandardError.ReadToEndAsync()
        if ($Tool -eq 'pg_dump') {
            $buffer = [byte[]]::new(65536)
            while (($read = $p.StandardOutput.BaseStream.Read($buffer,0,$buffer.Length)) -gt 0) {
                if ($result.Length + $read -gt $limit) { throw 'Archive exceeds the 256 MiB local limit.' }
                $result.Write($buffer,0,$read)
            }
        } else {
            $p.StandardInput.BaseStream.Write($Bytes,0,$Bytes.Length)
            $p.StandardInput.BaseStream.Close()
        }
        $p.WaitForExit()
        $errors.Wait()
        if ($p.ExitCode -ne 0) { throw "$Tool failed (exit $($p.ExitCode))." }
        if ($Tool -eq 'pg_dump') { return ,$result.ToArray() }
    } finally {
        if ($p.Id -and !$p.HasExited) { $p.Kill(); $p.WaitForExit() }
        $result.Dispose()
        $p.Dispose()
    }
}

function Read-Archive([string]$Path) {
    if ((Get-Item -LiteralPath $Path).Length -gt ($limit + 1MB)) { throw 'Oversized archive.' }
    $bytes = [Security.Cryptography.ProtectedData]::Unprotect([IO.File]::ReadAllBytes($Path),$null,'CurrentUser')
    if ($bytes.Length -lt 5 -or [Text.Encoding]::ASCII.GetString($bytes,0,5) -ne 'PGDMP') {
        throw 'Invalid archive format.'
    }
    return ,$bytes
}

function Assert-Database([string]$db) {
    $check = @"
WITH schema_version AS (
 SELECT EXISTS (SELECT 1 FROM "__EFMigrationsHistory" WHERE "MigrationId"='20261224033337_TrialRequests') AS trials,
        EXISTS (SELECT 1 FROM "__EFMigrationsHistory" WHERE "MigrationId"='20261215081223_VendorPricing') AS pricing,
        EXISTS (SELECT 1 FROM "__EFMigrationsHistory" WHERE "MigrationId"='20261216012218_ApprovalFlow') AS approvals,
        EXISTS (SELECT 1 FROM "__EFMigrationsHistory" WHERE "MigrationId"='20261217044434_VendorPayables') AS payables,
        EXISTS (SELECT 1 FROM "__EFMigrationsHistory" WHERE "MigrationId"='20261217064439_CloudRuntime') AS cloud,
        EXISTS (SELECT 1 FROM "__EFMigrationsHistory" WHERE "MigrationId"='20261217095128_PaymentReversals') AS reversals,
        EXISTS (SELECT 1 FROM "__EFMigrationsHistory" WHERE "MigrationId"='20261218060943_PayableReminders') AS reminders,
        EXISTS (SELECT 1 FROM "__EFMigrationsHistory" WHERE "MigrationId"='20261222083725_SubscriptionBilling') AS billing
)
SELECT count(*) = (CASE WHEN (SELECT trials FROM schema_version) THEN 17 WHEN (SELECT billing FROM schema_version) THEN 16 WHEN (SELECT reversals FROM schema_version) THEN 13 WHEN (SELECT cloud FROM schema_version) THEN 12 WHEN (SELECT payables FROM schema_version) THEN 10 WHEN (SELECT approvals FROM schema_version) THEN 8 WHEN (SELECT pricing FROM schema_version) THEN 7 ELSE 6 END)
 AND (NOT (SELECT trials FROM schema_version) OR (
    EXISTS (SELECT FROM pg_class WHERE oid=to_regclass('public."TrialRequests"') AND relforcerowsecurity)
    AND (SELECT count(*)=4 FROM pg_policies WHERE schemaname='public' AND tablename='TrialRequests'
           AND policyname IN ('trial_intake','trial_admin_read','trial_admin_update','trial_remove'))
 ))
 AND (NOT (SELECT reminders FROM schema_version) OR (
    EXISTS (SELECT FROM pg_policies WHERE schemaname='public' AND tablename='Users' AND policyname='reminder_scan' AND roles=ARRAY['vendorcheck_owner']::name[])
    AND (SELECT count(*)=4 FROM information_schema.columns
         WHERE table_schema='public' AND table_name='Users'
         AND column_name IN ('PayableReminders','ReminderAttemptDay','ReminderStatus','ReminderSentAt')
         AND has_column_privilege('vendorcheck_app','public."Users"',column_name,'UPDATE'))
    AND (SELECT count(*)=2 FROM pg_proc
         WHERE pronamespace='public'::regnamespace AND pronargs=0 AND prosecdef
         AND proname IN ('payable_reminder_tenants','payable_reminder_recipients')
         AND has_function_privilege('vendorcheck_app',oid,'EXECUTE')
         AND NOT has_function_privilege('public',oid,'EXECUTE'))
 ))
 AND bool_and(rowsecurity) FROM pg_tables WHERE schemaname='public'
 AND tablename IN ('Users','Tenants','Vendors','ReconciliationRuns','ReconciliationRows','AdminEvents','VendorContracts','ApprovalEvents','VendorPayables','VendorPayments','VendorPaymentReversals','DataProtectionKeys','OtpChallenges','PlanPrices','SubscriptionOrders','SubscriptionReceipts','TrialRequests');
"@
    $ok = $check | psql @pg -X -Atq -d $db -v ON_ERROR_STOP=1
    if ($LASTEXITCODE -or $ok -ne 't') { throw 'Check application tables, RLS and reminder permissions.' }
    $checkAdmin = 'SELECT count(*) FROM public."Users" WHERE "Role"=''Admin'';'
    $admins = $checkAdmin | psql @pg -X -Atq -d $db -v ON_ERROR_STOP=1
    if ($LASTEXITCODE -or $admins -ne '1') { throw 'Expected one administrator.' }
}

function Restore-Isolated([byte[]]$Bytes) {
    $db = 'vc_recovery_' + [guid]::NewGuid().ToString('N')
    createdb @pg -T template0 -O vendorcheck_owner $db
    if ($LASTEXITCODE) { throw 'Could not create isolated restore target.' }
    $keep = $false
    try {
        psql @pg -X -q -v ON_ERROR_STOP=1 -d $db -c "REVOKE ALL ON DATABASE $db FROM PUBLIC; REVOKE CREATE ON SCHEMA public FROM PUBLIC;"
        if ($LASTEXITCODE) { throw 'Cannot isolate recovery database.' }
        Invoke-ArchiveTool pg_restore "$pg -d $db --single-transaction --exit-on-error" $Bytes
        Assert-Database $db
        $keep = $Action -eq 'recover'
        if ($keep) { Write-Host "Isolated recovery database retained: $db" }
    } finally {
        if (!$keep) {
            if ($db -cnotmatch '^vc_recovery_[a-f0-9]{32}$') { throw 'Unexpected recovery target.' }
            dropdb @pg $db
            if ($LASTEXITCODE) { throw "Cleanup failed: $db" }
        }
    }
}

Assert-PrivateDirectory $base
[IO.Directory]::CreateDirectory($folder) | Out-Null
Assert-PrivateDirectory $folder
$server = psql @pg -X -Atq -d postgres -v ON_ERROR_STOP=1 -c 'SHOW data_directory'
if ($LASTEXITCODE -or !$server -or $server.Replace('/','\') -ne (Join-Path $base 'pgdata')) {
    throw 'Expected local VendorCheck PostgreSQL cluster.'
}
$guard = [IO.File]::Open((Join-Path $folder 'backup.lock'),'OpenOrCreate','ReadWrite','None')
try {
    $archives = @(Get-Archives)
    if ($Action -in 'verify','recover') {
        if ($Archive) { $archives = @($archives | Where-Object Name -eq $Archive) }
        if (!$archives.Count) { throw 'Backup not found.' }
        Restore-Isolated (Read-Archive $archives[0].FullName)
        Write-Host "Restore checked: $($archives[0].Name)"
        return
    }
    $now = [TimeZoneInfo]::ConvertTimeBySystemTimeZoneId([DateTime]::UtcNow,'SE Asia Standard Time')
    $day = $now.ToString('yyyyMMdd')
    if ($Action -eq 'daily') {
        $today = $archives | Where-Object Name -like "vc-daily-$day-*" | Select-Object -First 1
        if ($today) {
            try { $null = Read-Archive $today.FullName; return }
            catch { Write-Warning 'Cannot validate the last daily backup. Retrying.' }
        }
    }
    $name = "vc-$Action-$day-" + $now.ToString('HHmmss') + '-' + [guid]::NewGuid().ToString('N').Substring(0,12) + '.dpapi'
    $final = Join-Path $folder $name
    $tmp = "$final.partial"
    $env:PGOPTIONS = '-c default_transaction_read_only=on'
    Assert-Database 'vendorcheck'
    $dump = Invoke-ArchiveTool pg_dump "$pg -d vendorcheck -Fc --lock-wait-timeout=15s"
    $encrypted = [Security.Cryptography.ProtectedData]::Protect($dump,$null,'CurrentUser')
    $dump = $null
    $stream = [IO.File]::Open($tmp,'CreateNew','Write','None')
    try {
        try { $stream.Write($encrypted,0,$encrypted.Length); $stream.Flush($true) }
        finally { $stream.Dispose() }
        Invoke-ArchiveTool pg_restore '--file=NUL --exit-on-error' (Read-Archive $tmp)
        [IO.File]::Move($tmp,$final)
    } finally {
        if (Test-Path -LiteralPath $tmp) { Remove-Item -LiteralPath $tmp }
    }
    Write-Host "Encrypted VendorCheck backup: $name"
    # Expire both categories after publishing a verified replacement. Never rotate unrelated files.
    $cutoff = $now.AddDays(-30).ToString('yyyyMMdd')
    $remaining = @{ daily = 14; now = 5 }
    $remaining[$Action]--
    foreach ($file in $archives) {
        $parts = $file.Name.Split('-')
        if ($parts[2] -le $cutoff -or $remaining[$parts[1]] -le 0) {
            Remove-Item -LiteralPath $file.FullName
        } else { $remaining[$parts[1]]-- }
    }
} finally { $guard.Dispose() }
