@echo off
setlocal
cd /d "%~dp0"

powershell.exe -NoLogo -NoProfile -Command ^
  "$ErrorActionPreference = 'Stop';" ^
  "$appPort = if ($env:PORT) { [int]$env:PORT } else { 3000 };" ^
  "$appUrl = 'http://127.0.0.1:' + $appPort + '/';" ^
  "function Test-RiskRegister { try { (Invoke-WebRequest -Uri $appUrl -UseBasicParsing -TimeoutSec 1).Content.Contains('schedule-inputs') } catch { $false } };" ^
  "if (-not (Test-RiskRegister)) {" ^
  "  $nodeCommand = Get-Command node.exe -ErrorAction SilentlyContinue;" ^
  "  $nodePath = $nodeCommand.Source;" ^
  "  if (-not $nodePath) { $nodePath = Join-Path $env:USERPROFILE '.cache\codex-runtimes\codex-primary-runtime\dependencies\node\bin\node.exe' };" ^
  "  if (-not (Test-Path -LiteralPath $nodePath)) { throw 'Node.js 24 or later is required to start Risk Register.' };" ^
  "  $server = Start-Process -FilePath $nodePath -ArgumentList 'server.js' -WorkingDirectory (Get-Location).Path -WindowStyle Hidden -PassThru;" ^
  "  $ready = $false;" ^
  "  for ($attempt = 0; $attempt -lt 30 -and -not $server.HasExited; $attempt++) {" ^
  "    if (Test-RiskRegister) { $ready = $true; break };" ^
  "    Start-Sleep -Milliseconds 200;" ^
  "  };" ^
  "  if (-not $ready) { throw ('Risk Register could not start at ' + $appUrl) };" ^
  "};" ^
  "Start-Process -FilePath ($appUrl + '#schedule')"
if errorlevel 1 pause
