param(
  [string]$TaskName = "VolleyRate-LocalUpdater",
  [string]$ScriptPath = "",
  [string]$DataDir = (Join-Path $env:USERPROFILE "VolleyRateData\vblineup")
)

$ErrorActionPreference = "Stop"

if (-not $ScriptPath) {
  $ScriptPath = Join-Path $PSScriptRoot "update_all.py"
}
$ScriptPath = (Resolve-Path $ScriptPath).Path

# Prefer pythonw.exe so no console window flashes during background updates
$pythonw = (Get-Command pythonw.exe -ErrorAction SilentlyContinue | Select-Object -First 1).Source
$pythonExe = if ($pythonw) { $pythonw } else { (Get-Command python.exe -ErrorAction Stop | Select-Object -First 1).Source }

$argList = "`"$ScriptPath`" --background --data-dir `"$DataDir`""
$action = New-ScheduledTaskAction -Execute $pythonExe -Argument $argList -WorkingDirectory (Split-Path $ScriptPath -Parent)

# Conservative match-day checks (Tue/Wed/Sat/Sun 22:30) + current-user logon catch-up (2-min delay)
$triggerWeekly = New-ScheduledTaskTrigger -Weekly -DaysOfWeek Tuesday,Wednesday,Saturday,Sunday -At "22:30"
$triggerLogon = New-ScheduledTaskTrigger -AtLogOn -User "$env:USERDOMAIN\$env:USERNAME"
$triggerLogon.Delay = "PT2M"

$settings = New-ScheduledTaskSettingsSet `
  -StartWhenAvailable `
  -DontStopIfGoingOnBatteries `
  -AllowStartIfOnBatteries `
  -MultipleInstances IgnoreNew `
  -ExecutionTimeLimit (New-TimeSpan -Minutes 20) `
  -Hidden

# Idempotent: -Force updates/replaces existing task cleanly without duplicating
Register-ScheduledTask `
  -TaskName $TaskName `
  -Action $action `
  -Trigger @($triggerWeekly, $triggerLogon) `
  -Settings $settings `
  -Description "VolleyRate conservative local-only background updater (no UI/folder popup, overlap-safe)" `
  -Force | Out-Null

$task = Get-ScheduledTask -TaskName $TaskName
Write-Host "OK: Scheduled task '$($task.TaskName)' registered (State=$($task.State), MultipleInstances=$($task.Settings.MultipleInstances), StartWhenAvailable=$($task.Settings.StartWhenAvailable))."
Write-Host "    Executable: $pythonExe"
Write-Host "    Arguments : $argList"
