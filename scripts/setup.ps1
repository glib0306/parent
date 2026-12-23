# One-time setup on a Windows development machine.
$ErrorActionPreference = 'Stop'
$root = Split-Path -Parent $PSScriptRoot

Write-Host '== Backend'
Set-Location "$root\backend"
if (-not (Test-Path .env)) { Copy-Item .env.example .env }
npm ci
npm run db:migrate
npm run db:seed

Write-Host '== AI engine'
Set-Location "$root\ai-engine"
if (-not (Test-Path .venv)) { python -m venv .venv }
.\.venv\Scripts\python.exe -m pip install -r requirements.txt
.\.venv\Scripts\python.exe -m training.train

Write-Host '== Frontend'
Set-Location "$root\frontend"
if (-not (Test-Path .env.local)) { Copy-Item .env.example .env.local }

Write-Host 'Done. Run scripts\start-dev.ps1'
