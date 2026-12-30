# Runs the .exe against a simulated Riot Client: measures usage and checks that it stops polling when minimized.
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
  "Processes: {0} | Private memory: {1:N0} MB | Idle CPU: {2:N2} % | .exe: {3:N1} MB" -f $p.Count, (($p | Measure-Object PrivateMemorySize64 -Sum).Sum / 1MB), $cpu, ((Get-Item $Exe).Length / 1MB)
  if ($visible -lt 1) { throw 'It never polled the Riot Client with the window open' }

  Add-Type -Namespace Win -Name Api -MemberDefinition '[DllImport("user32.dll")] public static extern bool ShowWindow(IntPtr h, int c);'
  $app.Refresh(); $window = $app.MainWindowHandle
  [Win.Api]::ShowWindow($window, 6) | Out-Null
  Start-Sleep 3
  $before = Hits
  Start-Sleep 35
  $minimized = (Hits) - $before
  [Win.Api]::ShowWindow($window, 9) | Out-Null
  Start-Sleep 4
  $restored = (Hits) - $before - $minimized
  "Requests: $visible open (32 s) | $minimized minimized (35 s) | $restored after restoring"
  if ($minimized -ne 0) { throw 'It kept polling while minimized' }
  if ($restored -lt 1) { throw 'It did not resume after restoring' }
} finally {
  Stop-Process -Id $app.Id, $fake.Id -ErrorAction SilentlyContinue
}
