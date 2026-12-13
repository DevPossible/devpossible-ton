#Requires -Version 7.0
<# Exchange the shared TON-3 / TON-4 fixtures through every language's public API. #>
[CmdletBinding()]
param(
    [string]$ExamplesPath,
    # Root E2E has already rebuilt JavaScript as part of its packed consumer test.
    [switch]$SkipBuild
)

Set-StrictMode -Version Latest
$ErrorActionPreference = 'Stop'
$root = Split-Path -Parent $PSScriptRoot
$python = Join-Path $root $(if ($IsWindows) { '.venv/Scripts/python.exe' } else { '.venv/bin/python' })
if (-not (Test-Path -LiteralPath $python -PathType Leaf)) {
    throw 'The repository Python environment is missing. Run ./initialize.ps1 first.'
}
$options = @()
if ($ExamplesPath) {
    $options = @('--examples', (Resolve-Path -LiteralPath $ExamplesPath).Path)
}

Push-Location -LiteralPath $root
try {
    if (-not $SkipBuild) {
        npm --prefix src/JavaScript/devpossible-ton run build
        if ($LASTEXITCODE) { throw 'Could not build the JavaScript library.' }
    }
    dotnet build tests/e2e/dotnet/Consumer.csproj --configuration Release --nologo
    if ($LASTEXITCODE) { throw 'Could not build the .NET conformance consumer.' }
    & $python -X utf8 tests/e2e/exchange.py @options
    if ($LASTEXITCODE) { throw "TON conformance failed (exit $LASTEXITCODE)." }
}
finally {
    Pop-Location
}
