param([switch]$Init)
$ErrorActionPreference = 'Stop'
. (Join-Path $PSScriptRoot 'credential-files.ps1')
$files = Get-VendorCheckCredentialFiles
$path = $files.VC_FIRST_ADMIN_FILE
if ($Init) {
    if ($env:VC_TEST_DATABASE -or (Test-Path -LiteralPath $path)) { throw 'Refusing to replace the admin credential.' }
    $bytes = New-Object byte[] 24
    $rng = [Security.Cryptography.RandomNumberGenerator]::Create()
    try { $rng.GetBytes($bytes) } finally { $rng.Dispose() }
    $password = [Convert]::ToBase64String($bytes)
    $protected = ConvertFrom-SecureString (ConvertTo-SecureString $password -AsPlainText -Force)
    $stream = [IO.File]::Open($path, 'CreateNew', 'Write', 'None')
    try {
        $buffer = [Text.Encoding]::ASCII.GetBytes($protected)
        $stream.Write($buffer,0,$buffer.Length)
    } finally { $stream.Dispose() }
    $password | dotnet (Join-Path $PSScriptRoot 'bin\Release\net10.0\VendorCheck.Api.dll') --init-admin
    if ($LASTEXITCODE -ne 0) { throw 'Provisioning failed. Check admin status before retrying.' }
    Write-Host 'Admin provisioned. Use admin.bat on this Windows account.'
    return
}
if (!(Test-Path -LiteralPath $path)) { Write-Host 'No initial password available.'; return }
# Never display the initial password after rotation.
$env:Path = "$env:USERPROFILE\tools\pgsql\bin;$env:Path"
$env:PGPASSFILE = $files.VC_APP_PASSWORD_FILE
$pending = @"
BEGIN READ ONLY;
SET LOCAL vendorcheck.auth_email = 'admin@vendorcheck.local';
SELECT count(*) FROM "Users" WHERE "Role"='Admin' AND "MustChangePassword" AND NOT "IsBlocked";
ROLLBACK;
"@ | psql -X -w -qAt -h 127.0.0.1 -p 55432 -U vendorcheck_app -d vendorcheck -v ON_ERROR_STOP=1
if ($LASTEXITCODE) { throw 'Start VendorCheck before checking first sign-in.' }
if ($pending -ne '1') {
    Write-Host 'The temporary password is no longer active. Open https://127.0.0.1:5187/ with your current password.'
    return
}
$secure = ConvertTo-SecureString ([IO.File]::ReadAllText($path))
$credential = [PSCredential]::new('admin@vendorcheck.local', $secure)
Write-Host 'Open https://127.0.0.1:5187/ and change the temporary password on first login.'
Write-Host $credential.UserName
Write-Host $credential.GetNetworkCredential().Password
