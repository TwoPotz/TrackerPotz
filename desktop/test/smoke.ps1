# Arranca el .exe contra un Riot Client simulado: mide consumo y comprueba que minimizada no consulta.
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
  if ($app.HasExited) { throw "La app se cerró sola con código $($app.ExitCode)" }
  $ids = Tree $app.Id
  $start = Cpu $ids; $before = Hits
  Start-Sleep 32
  $visible = (Hits) - $before
  $cpu = ((Cpu $ids) - $start) / 32 / [Environment]::ProcessorCount * 100
  $p = Get-Process -Id $ids -ErrorAction SilentlyContinue
  "Procesos: {0} | Memoria privada: {1:N0} MB | CPU en reposo: {2:N2} % | .exe: {3:N1} MB" -f $p.Count, (($p | Measure-Object PrivateMemorySize64 -Sum).Sum / 1MB), $cpu, ((Get-Item $Exe).Length / 1MB)
  if ($visible -lt 1) { throw 'Con la ventana abierta no consultó al Riot Client' }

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
  "Consultas: $visible abierta (32 s) | $minimized minimizada (35 s) | $restored al restaurar"
  if ($minimized -ne 0) { throw 'Minimizada siguió consultando' }
  if ($restored -lt 1) { throw 'No reanudó al restaurar' }
} finally {
  Stop-Process -Id $app.Id, $fake.Id -ErrorAction SilentlyContinue
}
