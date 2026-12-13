#Requires -Version 7.0
# TON-2. Validate the exact index during commits, the working copy during builds.
param([switch]$Staged)
$ErrorActionPreference = 'Stop'
Push-Location "$PSScriptRoot/.."
try {
    $python = if ($IsWindows) { '.venv/Scripts/python.exe' } else { '.venv/bin/python' }
    if (!(Test-Path $python)) { throw 'Run ./initialize.ps1 to install the Gherkin parser.' }
    if (!$Staged) {
        $problems = & ./scripts/aa-sdlc/Test-FeatureProvenance.ps1 -FeaturesRoot test/gherkin
        if ($problems) { throw ($problems -join "`n") }
    }
    $options = if ($Staged) { '--staged' }
    & $python tests/integration/check_requirements.py @options
    if ($LASTEXITCODE) { throw 'The TON requirements check failed.' }
} finally {
    Pop-Location
}
