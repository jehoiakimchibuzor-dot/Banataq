# Switches the AI to a free OpenAI-compatible provider (Groq).
# Run: powershell -ExecutionPolicy Bypass -File "C:\Users\User\Documents\Default Project\scripts\set-free-ai.ps1"

$path = "C:\Users\User\Documents\Default Project\.env"
if (-not (Test-Path -LiteralPath $path)) { throw "Could not find .env at $path" }

$key = Read-Host "Paste your free Groq API key (starts with gsk_), then press Enter"
if ([string]::IsNullOrWhiteSpace($key)) { throw "Key required. Nothing was changed." }

$lines = Get-Content -LiteralPath $path
$hasBase = [bool]($lines | Where-Object { $_ -match '^OPENAI_BASE_URL=' })
$hasModel = [bool]($lines | Where-Object { $_ -match '^AI_MODEL=' })
$hasStrong = [bool]($lines | Where-Object { $_ -match '^AI_MODEL_STRONG=' })

$out = @()
foreach ($line in $lines) {
  if ($line -match '^OPENAI_API_KEY=') {
    $out += "OPENAI_API_KEY=$key"
    if (-not $hasBase) { $out += "OPENAI_BASE_URL=https://api.groq.com/openai/v1" }
    if (-not $hasModel) { $out += "AI_MODEL=openai/gpt-oss-20b" }
    if (-not $hasStrong) { $out += "AI_MODEL_STRONG=openai/gpt-oss-120b" }
  }
  elseif ($line -match '^OPENAI_BASE_URL=') { $out += "OPENAI_BASE_URL=https://api.groq.com/openai/v1" }
  elseif ($line -match '^AI_MODEL_STRONG=') { $out += "AI_MODEL_STRONG=openai/gpt-oss-120b" }
  elseif ($line -match '^AI_MODEL=') { $out += "AI_MODEL=openai/gpt-oss-20b" }
  else { $out += $line }
}

[System.IO.File]::WriteAllLines($path, $out, [System.Text.UTF8Encoding]::new($false))
Write-Host ""
Write-Host "Done. AI switched to free Groq. Restart the app before retrying."
