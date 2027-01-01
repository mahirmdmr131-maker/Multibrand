param([string]$AgentDir = "$PSScriptRoot")
$ErrorActionPreference = 'Stop'
if (-not (Get-Command node -ErrorAction SilentlyContinue)) { throw 'Node.js 20+ is required on the Windows print-agent PC.' }
$config = Join-Path $AgentDir 'config.json'
if (-not (Test-Path $config)) { Copy-Item (Join-Path $AgentDir 'config.example.json') $config; Write-Host 'Created config.json. Edit it first, then run this installer again.'; exit 0 }
$taskName = 'BillingAM Windows Print Agent'
$node = (Get-Command node).Source
$script = Join-Path $AgentDir 'agent.cjs'
# Run as the current Windows user at logon so per-user USB/network printers are visible.
$action = New-ScheduledTaskAction -Execute $node -Argument "`"$script`" `"$config`"" -WorkingDirectory $AgentDir
$trigger = New-ScheduledTaskTrigger -AtLogOn -User $env:USERNAME
$principal = New-ScheduledTaskPrincipal -UserId $env:USERNAME -LogonType Interactive -RunLevel Limited
Register-ScheduledTask -TaskName $taskName -Action $action -Trigger $trigger -Principal $principal -Force | Out-Null
Start-ScheduledTask -TaskName $taskName
Write-Host "Installed and started: $taskName for $env:USERNAME"
