# Values in .env are filenames inside the current user's private data directory.
# Parse only known keys. Never execute .env or pass its contents to the browser.
function Get-VendorCheckCredentialFiles {
    $files = @{
        VC_APP_PASSWORD_FILE = 'app.pgpass'
        VC_OWNER_PASSWORD_FILE = 'owner.pgpass'
        VC_ADMIN_PASSWORD_FILE = 'admin.pgpass'
        VC_OTP_CONFIG_FILE = 'otp.config.protected'
        VC_FIRST_ADMIN_FILE = 'first-admin.dpapi'
    }
    $settings = Join-Path (Split-Path -Parent $PSScriptRoot) '.env'
    $seen = @{}
    if (Test-Path -LiteralPath $settings -PathType Leaf) {
        foreach ($line in [IO.File]::ReadLines($settings)) {
            $pair = $line.Split([char]'=', 2)
            $key = $pair[0].Trim()
            if (!$files.ContainsKey($key)) { continue }
            $name = ([string]$pair[1]).Trim()
            if ($seen.ContainsKey($key) -or $name -notmatch '^[A-Za-z0-9_-][A-Za-z0-9_.-]{0,99}$' -or
                [IO.Path]::GetExtension($name) -ne [IO.Path]::GetExtension($files[$key])) {
                throw "Invalid filename or duplicate key in .env for $key"
            }
            $files[$key] = $name
            $seen[$key] = $true
        }
    }
    if (@($files.Values | Sort-Object -Unique).Count -ne $files.Count) {
        throw 'Each credential file must have a different name in .env.'
    }
    $dir = Join-Path $env:LOCALAPPDATA 'VendorCheck'
    foreach ($key in @($files.Keys)) { $files[$key] = Join-Path $dir $files[$key] }
    return $files
}
