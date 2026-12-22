param(
  [string]$TaskName = "VolleyRate-LocalUpdater"
)

$ErrorActionPreference = "Stop"

$existing = Get-ScheduledTask -TaskName $TaskName -ErrorAction SilentlyContinue
if ($null -eq $existing) {
  Write-Host "OK: Scheduled task '$TaskName' is already absent (nothing to remove)."
  exit 0
}

Unregister-ScheduledTask -TaskName $TaskName -Confirm:$false
Write-Host "OK: Scheduled task '$TaskName' removed cleanly."
