# Run from tests/api.ps1 after the API tests have provisioned their disposable admin.
$ErrorActionPreference = 'Stop'
if ($env:VC_TEST_DATABASE -cnotmatch '^vendorcheck_test_[a-f0-9]{32}$') { throw 'Expected an isolated test database.' }
. (Join-Path $PSScriptRoot '..\backend\admin-recovery.ps1')

function Assert-VendorCheckRecoveryLogin([string]$Encrypted, [int]$Expected) {
    $secure = ConvertTo-SecureString $Encrypted
    $credential = [PSCredential]::new('admin@vendorcheck.local', $secure)
    $password = $credential.GetNetworkCredential().Password
    if ($password.Length -ne 32 -or $Encrypted.Contains($password)) { throw 'Invalid protected credential.' }
    $body = @{email=$credential.UserName; password=$password} | ConvertTo-Json -Compress
    $status = 200
    try {
        Invoke-RestMethod 'https://127.0.0.1:5191/api/v1/auth/login' -Method Post -TimeoutSec 10 -MaximumRedirection 0 -Headers @{'X-VendorCheck'='1'} -ContentType 'application/json' -Body $body | Out-Null
    } catch {
        $status = [int]$_.Exception.Response.StatusCode
    }
    if ($status -ne $Expected) { throw "Expected login status $Expected, got $status." }
}

$path = Join-Path ([IO.Path]::GetTempPath()) ("vc-reset-" + [guid]::NewGuid().ToString('N') + '.dpapi')
if ((Test-Path -LiteralPath $path) -or (Test-Path -LiteralPath "$path.pending")) { throw 'Existing test credential.' }
try {
    Reset-VendorCheckAdminPassword $path
    $first = [IO.File]::ReadAllText($path)
    Assert-VendorCheckRecoveryLogin $first 428
    Reset-VendorCheckAdminPassword $path
    $second = [IO.File]::ReadAllText($path)
    Assert-VendorCheckRecoveryLogin $first 401
    Assert-VendorCheckRecoveryLogin $second 428
    if (Test-Path -LiteralPath "$path.pending") { throw 'Unexpected pending credential.' }

    # Deny replacement after the CLI commits. The new password must still be recoverable.
    $lock = [IO.File]::Open($path, 'Open', 'Read', 'Read')
    try {
        try { Reset-VendorCheckAdminPassword $path; throw 'Expected a publication failure.' }
        catch { if ($_.Exception.Message -notlike 'Admin password changed.*') { throw } }
    } finally { $lock.Dispose() }
    if ([IO.File]::ReadAllText($path) -cne $second) { throw 'Old file was overwritten.' }
    $pending = [IO.File]::ReadAllText("$path.pending")
    Assert-VendorCheckRecoveryLogin $second 401
    Assert-VendorCheckRecoveryLogin $pending 428
    try { Reset-VendorCheckAdminPassword $path; throw 'Reset replaced a pending credential.' }
    catch [IO.IOException] { }
    if ([IO.File]::ReadAllText("$path.pending") -cne $pending) { throw 'Lost pending credential.' }
    Assert-VendorCheckRecoveryLogin $pending 428
    Write-Host 'Admin recovery passed: create, replace, locked destination, pending retry, login and rotation.'
} finally {
    foreach ($file in @($path, "$path.pending")) {
        if (Test-Path -LiteralPath $file) { Remove-Item -LiteralPath $file -Force }
    }
}
