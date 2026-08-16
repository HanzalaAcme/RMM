param(
  [string]$SetupToken = $env:RMM_SETUP_TOKEN,
  [string]$Port = "4141"
)

$ErrorActionPreference = "Stop"
$repo = Split-Path -Parent $PSScriptRoot
Set-Location $repo

$envFile = Join-Path $repo ".env.local"
if (Test-Path -LiteralPath $envFile) {
  Get-Content -LiteralPath $envFile | ForEach-Object {
    $line = $_.Trim()
    if ($line.Length -eq 0 -or $line.StartsWith("#")) { return }
    $separator = $line.IndexOf("=")
    if ($separator -lt 1) { return }
    $name = $line.Substring(0, $separator).Trim()
    $value = $line.Substring($separator + 1).Trim().Trim('"').Trim("'")
    [Environment]::SetEnvironmentVariable($name, $value, "Process")
  }
}

if ([string]::IsNullOrWhiteSpace($SetupToken)) {
  $SetupToken = $env:RMM_SETUP_TOKEN
}

if ([string]::IsNullOrWhiteSpace($SetupToken)) {
  throw "Set RMM_SETUP_TOKEN or pass -SetupToken with a long random first-install token."
}

$env:RMM_SETUP_TOKEN = $SetupToken
$env:RMM_DB_DRIVER = "postgres"
$env:RMM_SEED_DEMO = "false"
$env:RMM_ENABLE_DEV_AUTH = "false"
$env:PORT = $Port

npm run dev
