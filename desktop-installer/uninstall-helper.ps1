# Pixa - uninstall helper
# Removes the Desktop + Start Menu shortcuts and the local app profile.

$appDir = Join-Path $env:LOCALAPPDATA 'Pixa'
foreach ($base in @([Environment]::GetFolderPath('Desktop'), [Environment]::GetFolderPath('Programs'))) {
  $p = Join-Path $base 'Pixa.lnk'
  if (Test-Path $p) { Remove-Item $p -Force }
}
if (Test-Path $appDir) {
  try {
    Remove-Item $appDir -Recurse -Force
  } catch {
    Write-Host 'Close the Pixa window first, then run Uninstall again.'
    exit 1
  }
}
Write-Host 'Pixa Desktop Edition removed.'
exit 0
