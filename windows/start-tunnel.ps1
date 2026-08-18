# Mode C — Windows PC side: maintain an SSH reverse tunnel that exposes the
# local Chrome CDP port (127.0.0.1:9222) to the Linux gateway server's
# 127.0.0.1:9222. The Linux gateway then connectOverCDP('http://127.0.0.1:9222')
# — the debug port is NEVER on the network.
#
# Requires OpenSSH (built into Win10/11) and an SSH key/password for the gateway.
# Run AFTER start-browser.ps1 (or in parallel — it waits/reconnects).
#
#   $env:GATEWAY_SSH = "linuxuser@gateway.server"
#   .\start-tunnel.ps1
#
# Make it always-on: Scheduled Task, trigger "At startup" / "On logon",
# "Run whether user is logged on or not". This script auto-reconnects.

$ErrorActionPreference = 'Stop'
$Gateway = $env:GATEWAY_SSH
if (-not $Gateway) { throw "Set GATEWAY_SSH=linuxuser@gateway.server" }
$Port = if ($env:CDP_PORT) { $env:CDP_PORT } else { '9222' }

Write-Host "Maintaining reverse tunnel: gateway 127.0.0.1:$Port  <-  local 127.0.0.1:$Port  (to $Gateway)"

while ($true) {
    $start = Get-Date
    Write-Host "[$start] ssh -R ${Port}:127.0.0.1:${Port} -N $Gateway"
    ssh -N `
        -o ServerAliveInterval=30 `
        -o ServerAliveCountMax=3 `
        -o ExitOnForwardFailure=yes `
        -R "${Port}:127.0.0.1:${Port}" `
        $Gateway
    $code = $LASTEXITCODE
    Write-Host "[$(Get-Date)] tunnel exited (code $code). Reconnecting in 5s..."
    # Avoid a tight reconnect loop if ssh fails immediately (e.g. wrong host)
    Start-Sleep -Seconds 5
}
