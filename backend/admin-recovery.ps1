# Called only after the local/cloud command has confirmed the target and operator.
function Reset-VendorCheckAdminPassword([string]$CredentialPath) {
    $dll = Join-Path $PSScriptRoot 'bin\Release\net10.0\VendorCheck.Api.dll'
    if (!(Test-Path -LiteralPath $dll -PathType Leaf)) { throw 'Build the Release API before resetting Admin.' }
    $dotnet = (Get-Command dotnet.exe -ErrorAction Stop).Source
    $bytes = New-Object byte[] 24
    $rng = [Security.Cryptography.RandomNumberGenerator]::Create()
    try { $rng.GetBytes($bytes) } finally { $rng.Dispose() }
    $password = [Convert]::ToBase64String($bytes)
    $protected = ConvertFrom-SecureString (ConvertTo-SecureString $password -AsPlainText -Force)

    [void][IO.Directory]::CreateDirectory((Split-Path -Parent $CredentialPath))
    # CreateNew also prevents concurrent resets from publishing the wrong password.
    $pending = "$CredentialPath.pending"
    $stream = [IO.File]::Open($pending, 'CreateNew', 'Write', 'None')
    try {
        $buffer = [Text.Encoding]::ASCII.GetBytes($protected)
        $stream.Write($buffer, 0, $buffer.Length)
        $stream.Flush($true)
    } finally { $stream.Dispose() }

    # Once the CLI starts, a disconnect can leave its commit status unknown.
    try {
        $password | & $dotnet $dll --reset-admin
        if ($LASTEXITCODE -ne 0) { throw 'Admin reset failed.' }
    } catch {
        throw "Admin reset NOT confirmed. Keep the encrypted file $pending and check docs/backup.md before retrying."
    }
    try {
        if ([IO.File]::Exists($CredentialPath)) {
            # Windows PowerShell 5.1 turns a plain $null string argument into an empty path.
            [IO.File]::Replace($pending, $CredentialPath, [System.Management.Automation.Language.NullString]::Value)
        } else {
            [IO.File]::Move($pending, $CredentialPath)
        }
    } catch {
        throw "Admin password changed. Cannot publish the encrypted file $pending. Follow docs/backup.md before signing in."
    }
}
