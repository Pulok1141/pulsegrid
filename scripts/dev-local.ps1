# PulseGrid One-Command Local Launcher (Windows PowerShell)
# Starts Node.js Control Plane (:4000), Python AI Triage (:8001), and Next.js Mission Control (:3000)

$ErrorActionPreference = "Stop"
$Root = Split-Path -Parent $PSScriptRoot

Write-Host "Starting PulseGrid local stack..." -ForegroundColor Cyan
Write-Host "  - API Control Plane : http://localhost:4000"
Write-Host "  - AI Triage Service : http://localhost:8001"
Write-Host "  - Mission Control   : http://localhost:3000"
Write-Host "Press Ctrl+C to stop all services.`n"

$ai = Start-Process -FilePath "uv" -ArgumentList "--directory", "$Root\services\ai-triage", "run", "uvicorn", "app.main:app", "--host", "0.0.0.0", "--port", "8001" -PassThru -NoNewWindow
$api = Start-Process -FilePath "npm.cmd" -ArgumentList "--workspace", "@pulsegrid/api", "run", "dev" -WorkingDirectory $Root -PassThru -NoNewWindow
$web = Start-Process -FilePath "npm.cmd" -ArgumentList "--workspace", "@pulsegrid/web", "run", "dev" -WorkingDirectory $Root -PassThru -NoNewWindow

try {
    Wait-Process -Id $api.Id, $ai.Id, $web.Id
} finally {
    Write-Host "`nStopping PulseGrid services..." -ForegroundColor Yellow
    foreach ($p in @($web, $api, $ai)) {
        if ($p -and -not $p.HasExited) {
            Stop-Process -Id $p.Id -Force -ErrorAction SilentlyContinue
        }
    }
}
