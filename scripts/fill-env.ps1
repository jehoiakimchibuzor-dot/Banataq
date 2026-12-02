# Fills the three Supabase values into .env without touching anything else.
# Run from anywhere:
#   powershell -ExecutionPolicy Bypass -File "C:\Users\User\Documents\Default Project\scripts\fill-env.ps1"

$path = "C:\Users\User\Documents\Default Project\.env"
if (-not (Test-Path -LiteralPath $path)) {
  throw "Could not find .env at $path"
}

$url = "https://guaeyogfluomxclboayrl.supabase.co"
$anon = Read-Host "Paste your Supabase PUBLISHABLE key, then press Enter"
$secret = Read-Host "Paste your Supabase SECRET key, then press Enter"

if ([string]::IsNullOrWhiteSpace($anon) -or [string]::IsNullOrWhiteSpace($secret)) {
  throw "Both keys are required. Nothing was changed."
}

$lines = Get-Content -LiteralPath $path
$out = $lines | ForEach-Object {
  if ($_ -match '^NEXT_PUBLIC_SUPABASE_URL=') { "NEXT_PUBLIC_SUPABASE_URL=$url" }
  elseif ($_ -match '^NEXT_PUBLIC_SUPABASE_ANON_KEY=') { "NEXT_PUBLIC_SUPABASE_ANON_KEY=$anon" }
  elseif ($_ -match '^SUPABASE_SERVICE_ROLE_KEY=') { "SUPABASE_SERVICE_ROLE_KEY=$secret" }
  else { $_ }
}

[System.IO.File]::WriteAllLines($path, $out, [System.Text.UTF8Encoding]::new($false))
Write-Host ""
Write-Host "Done. The three Supabase lines are filled in. Keep your keys private."
