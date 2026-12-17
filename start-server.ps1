# Starts the Laser ART Lixus site with the admin page enabled.
# The admin password and session secret live OUTSIDE the website folder, in
# ..\cnc-private\admin.env, so they can never be served to visitors.
# First run: a strong password is generated, saved there and shown once.
# To change the password, edit ADMIN_PASSWORD in that file and restart.

$ErrorActionPreference = 'Stop'
$site = $PSScriptRoot
$private = Join-Path (Split-Path $site -Parent) ((Split-Path $site -Leaf) + '-private')
$envFile = Join-Path $private 'admin.env'
$port = if ($args.Count -gt 0) { $args[0] } else { 8002 }

function New-RandomString([int]$length, [string]$chars) {
    $bytes = New-Object byte[] $length
    [System.Security.Cryptography.RandomNumberGenerator]::Create().GetBytes($bytes)
    -join ($bytes | ForEach-Object { $chars[$_ % $chars.Length] })
}

if (-not (Test-Path $envFile)) {
    New-Item -ItemType Directory -Force $private | Out-Null
    $password = New-RandomString 16 'ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnopqrstuvwxyz23456789'
    $secret = New-RandomString 64 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789'
    Set-Content -Path $envFile -Encoding ascii -Value @(
        "ADMIN_PASSWORD=$password",
        "SESSION_SECRET=$secret"
    )
    Write-Host ''
    Write-Host '  New admin password created and saved in:' -ForegroundColor Yellow
    Write-Host "  $envFile"
    Write-Host "  ADMIN_PASSWORD = $password" -ForegroundColor Green
    Write-Host ''
}

foreach ($line in Get-Content $envFile) {
    if ($line -match '^\s*([A-Z_]+)\s*=\s*(.*?)\s*$') {
        Set-Item -Path "env:$($Matches[1])" -Value $Matches[2]
    }
}
if (-not $env:ADMIN_PASSWORD -or -not $env:SESSION_SECRET) {
    throw "ADMIN_PASSWORD or SESSION_SECRET missing in $envFile"
}

Set-Location $site
Write-Host "  Site:  http://127.0.0.1:$port/"
Write-Host "  Admin: http://127.0.0.1:$port/admin.html  (password in $envFile)"
Write-Host ''
python -m uvicorn server:app --host 127.0.0.1 --port $port
