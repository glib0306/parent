# Starts the AI service, the API and the web app in three windows (Windows / PowerShell).
# Prerequisites: MySQL/MariaDB running, `npm install` done once in the project root,
# ai-engine/.venv created (see README.md).
# Ports: this machine also runs another project on 4000/4100/4200/5001, so SLPPCS uses
#   API 4300 (backend/.env PORT), AI 5301 (AI_PORT below + backend/.env AI_SERVICE_URL),
#   web 3000 (frontend/.env.local NEXT_PUBLIC_API_URL points at the API).
$root = Split-Path -Parent $PSScriptRoot
$aiPort = if ($env:AI_PORT) { $env:AI_PORT } else { '5301' }
Start-Process powershell -ArgumentList '-NoExit', '-Command', "cd '$root\ai-engine'; `$env:AI_PORT='$aiPort'; .\.venv\Scripts\python.exe -m api.server"
Start-Process powershell -ArgumentList '-NoExit', '-Command', "cd '$root\backend'; npm run dev"
Start-Process powershell -ArgumentList '-NoExit', '-Command', "cd '$root\frontend'; npm run dev"
Write-Host "AI service: http://127.0.0.1:$aiPort  API: http://localhost:4300/api/v1  Web: http://localhost:3000"
