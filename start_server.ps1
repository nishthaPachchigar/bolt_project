$ErrorActionPreference = 'Stop'
$backendDirectory = Join-Path $PSScriptRoot 'be'

Push-Location $backendDirectory
try {
    if (-not $env:GEMINI_API_KEY -and -not (Test-Path '.env')) {
        throw 'GEMINI_API_KEY is missing. Add it to be/.env or set it in this shell before starting the backend.'
    }

    npm.cmd run dev
    exit $LASTEXITCODE
}
finally {
    Pop-Location
}
