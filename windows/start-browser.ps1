# Mode C — Windows PC side: launch a DEDICATED Chrome with a local-only CDP
# debug port. The shared service account is logged into this profile manually
# (once). Keep this Chrome running; the Linux gateway attaches to it over an
# SSH reverse tunnel (see start-tunnel.ps1).
#
# Run on the Windows PC that stays on. No Node/Playwright needed here — this
# uses your normal installed Chrome.
#
# Optional env overrides:
#   $env:CHROME_PATH   = "C:\Program Files\Google\Chrome\Application\chrome.exe"
#   $env:SEARCH_PROFILE = "C:\dept-search-profile"
#   $env:CDP_PORT       = "9222"
#   $env:LOGIN_START_URL = "https://www.bing.com/"

$ErrorActionPreference = 'Stop'

$ChromePath = $env:CHROME_PATH
if (-not $ChromePath -or -not (Test-Path $ChromePath)) {
    foreach ($cand in @(
        "${env:ProgramFiles}\Google\Chrome\Application\chrome.exe",
        "${env:ProgramFiles(x86)}\Google\Chrome\Application\chrome.exe"
    )) {
        if ($cand -and (Test-Path $cand)) { $ChromePath = $cand; break }
    }
}
if (-not $ChromePath) { throw "Chrome not found. Set CHROME_PATH to your chrome.exe." }

$Profile = if ($env:SEARCH_PROFILE) { $env:SEARCH_PROFILE } else { 'C:\dept-search-profile' }
$Port    = if ($env:CDP_PORT)        { $env:CDP_PORT }        else { '9222' }
$Url     = if ($env:LOGIN_START_URL) { $env:LOGIN_START_URL } else { 'https://www.bing.com/' }

# A dedicated --user-data-dir is essential: if you reuse your default profile,
# Chrome just opens a window in the already-running process and the debug-port
# flag is ignored.
Start-Process $ChromePath -ArgumentList @(
    "--remote-debugging-port=$Port",
    "--remote-debugging-address=127.0.0.1",
    "--user-data-dir=$Profile",
    "--no-first-run",
    "--no-default-browser-check",
    $Url
)

Write-Host "Chrome started."
Write-Host "  CDP:    http://127.0.0.1:$Port  (local-only)"
Write-Host "  Profile: $Profile"
Write-Host "  Now sign in with the shared service account (SSO/2FA), then keep this Chrome open."
