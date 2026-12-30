# Runs the .exe against a simulated Riot Client: measures usage and checks that it stops polling when minimized and remembers its window.
param([string]$Exe)
$ErrorActionPreference = 'Stop'
$dir = Join-Path $env:RUNNER_TEMP 'riot'
New-Item -ItemType Directory -Force $dir | Out-Null
$openssl = 'C:\Program Files\Git\usr\bin\openssl.exe'
& $openssl req -x509 -newkey rsa:2048 -nodes -days 1 -subj '/CN=127.0.0.1' -keyout "$dir\key.pem" -out "$dir\cert.pem" 2>$null
$fake = Start-Process node -ArgumentList "$PSScriptRoot\fake-riot-client.mjs", $dir, "$dir\key.pem", "$dir\cert.pem" -PassThru -NoNewWindow
Start-Sleep 3
$env:LOCALAPPDATA = $dir
$app = Start-Process $Exe -PassThru
function Hits { @(Get-Content "$dir\hits.log" | Where-Object { $_ -like '200 *' }).Count }
function Tree($id) { $id; Get-CimInstance Win32_Process -Filter "ParentProcessId=$id" | ForEach-Object { Tree $_.ProcessId } }
function Cpu($ids) { (Get-Process -Id $ids -ErrorAction SilentlyContinue | Measure-Object CPU -Sum).Sum }
try {
  Start-Sleep 20
  if ($app.HasExited) { throw "The app exited by itself with code $($app.ExitCode)" }
  $ids = Tree $app.Id
  $start = Cpu $ids; $before = Hits
  Start-Sleep 32
  $visible = (Hits) - $before
  $cpu = ((Cpu $ids) - $start) / 32 / [Environment]::ProcessorCount * 100
  $p = Get-Process -Id $ids -ErrorAction SilentlyContinue
  "Processes: {0} | Private memory: {1:N0} MB | In RAM: {4:N0} MB | Idle CPU: {2:N2} % | .exe: {3:N1} MB" -f $p.Count, (($p | Measure-Object PrivateMemorySize64 -Sum).Sum / 1MB), $cpu, ((Get-Item $Exe).Length / 1MB), (($p | Measure-Object WorkingSet64 -Sum).Sum / 1MB)
  "Priority: " + (($p | ForEach-Object { "$($_.ProcessName) $($_.PriorityClass)" }) -join ', ')
  $app.Refresh()
  if ($app.PriorityClass -ne 'BelowNormal') { throw 'It competes with the game for the processor' }
  if ($visible -lt 1) { throw 'It never polled the Riot Client with the window open' }

  Add-Type -Namespace Win -Name Api -MemberDefinition '[DllImport("user32.dll")] public static extern bool ShowWindow(IntPtr h, int c);'
  $app.Refresh(); $window = $app.MainWindowHandle
  [Win.Api]::ShowWindow($window, 6) | Out-Null
  Start-Sleep 3
  $before = Hits; $start = Cpu $ids
  Start-Sleep 35
  $minimized = (Hits) - $before
  $cpu = ((Cpu $ids) - $start) / 35 / [Environment]::ProcessorCount * 100
  $p = Get-Process -Id $ids -ErrorAction SilentlyContinue
  "Minimized: private memory {0:N0} MB | in RAM {1:N0} MB | CPU {2:N2} %" -f (($p | Measure-Object PrivateMemorySize64 -Sum).Sum / 1MB), (($p | Measure-Object WorkingSet64 -Sum).Sum / 1MB), $cpu
  [Win.Api]::ShowWindow($window, 9) | Out-Null
  Start-Sleep 4
  $restored = (Hits) - $before - $minimized
  "Requests: $visible open (32 s) | $minimized minimized (35 s) | $restored after restoring"
  if ($minimized -ne 0) { throw 'It kept polling while minimized' }
  if ($restored -lt 1) { throw 'It did not resume after restoring' }

  $app.CloseMainWindow() | Out-Null
  if (-not $app.WaitForExit(5000)) { throw 'It did not close' }
  $place = Get-Content (Join-Path ([Environment]::GetFolderPath('LocalApplicationData')) 'dev.twopotz.trackerpotz\window.json') | ConvertFrom-Json
  "Window remembered: $($place.width)x$($place.height) at $($place.x),$($place.y)"
  if ($place.width -lt 300 -or $place.x -lt -30000) { throw 'It did not remember the window' }
} finally {
  Stop-Process -Id $app.Id, $fake.Id -ErrorAction SilentlyContinue
}
