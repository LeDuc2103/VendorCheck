$ErrorActionPreference = 'Stop'
# Only dev.mjs consumes this encrypted PFX over pipes. Never write it into the web root.
if (![Console]::IsInputRedirected -or ![Console]::IsOutputRedirected) { throw 'Run start.bat.' }
$pass = [Console]::ReadLine()
if ($pass -notmatch '^[a-f0-9]{64}$') { throw 'Missing one-time passphrase.' }
$now = Get-Date
$cert = Get-ChildItem -LiteralPath Cert:\CurrentUser\My |
    Where-Object { $_.Subject -eq 'CN=localhost' -and $_.HasPrivateKey -and
        $_.NotBefore -le $now -and $_.NotAfter -gt $now -and
        $_.Extensions.Oid.Value -contains '1.3.6.1.4.1.311.84.1.1' } |
    Sort-Object NotAfter -Descending | Select-Object -First 1
if (!$cert) { throw 'Missing .NET localhost certificate. Run dotnet dev-certs https --trust.' }
$pfx = $cert.Export([Security.Cryptography.X509Certificates.X509ContentType]::Pfx,$pass)
[Convert]::ToBase64String($cert.RawData)
[Convert]::ToBase64String($pfx)
