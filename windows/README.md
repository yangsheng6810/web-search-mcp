# Windows PC side (Mode C) — the “browser appliance”

This machine just runs your **real Chrome** (logged in once with the shared
service account) plus an **SSH reverse tunnel** to the Linux gateway server.
No Node, no Playwright, no npm here.

## One-time

1. Sign in to the shared account in the dedicated Chrome:
   ```powershell
   .\start-browser.ps1
   ```
   A separate Chrome opens (profile `C:\dept-search-profile`). Complete SSO/2FA,
   confirm you’re logged in to the search engine / portal, then **leave this
   Chrome running**.
2. Open the reverse tunnel to the Linux gateway:
   ```powershell
   $env:GATEWAY_SSH = "linuxuser@gateway.server"   # your gateway
   .\start-tunnel.ps1
   ```
   It prints `ssh -R 9222:127.0.0.1:9222 -N linuxuser@gateway.server` and stays
   in the foreground, auto-reconnecting if the link drops.

## Make it always-on (the PC “can stay on”)

Create two **Scheduled Tasks** (Task Scheduler → Create Task):

- Trigger: **At startup** *and* **On logon**; tick **Run whether user is logged
  on or not**; action:
  - Program: `powershell.exe`
  - Arguments: `-NoProfile -ExecutionPolicy Bypass -File "C:\path\to\start-browser.ps1"`
- A second task, same triggers, for `start-tunnel.ps1` (with `GATEWAY_SSH` set
  in the task’s environment, or hard-coded in a copy of the script).

Use `schtasks /create /tn "DeptSearchBrowser" /tr "powershell.exe -NoProfile -ExecutionPolicy Bypass -File ..." /sc onstart /ru SYSTEM /rp` …
(or the GUI). `start-tunnel.ps1` reconnects automatically, so transient network
blips heal themselves.

## Verify from the Windows PC

```powershell
curl http://127.0.0.1:9222/json/version   # should return Chrome's JSON blob
```

## Verify the tunnel reaches the Linux gateway

On the **Linux server**:
```bash
curl -s http://127.0.0.1:9222/json/version   # same JSON → tunnel works
```

If that works, the gateway (`npm start` on the Linux server with
`BROWSER_MODE=cdp`, `CDP_ENDPOINT=http://127.0.0.1:9222`) can drive this Chrome.

## Renewal

When the SSO session expires, just re-login in the dedicated Chrome window — no
scripts to rerun, the tunnel and Chrome stay up. The gateway picks up the live
session automatically.
