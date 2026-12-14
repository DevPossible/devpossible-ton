#Requires -Version 7.2
# Run this in a child process so Windows releases the bundled DLL before cleanup.
[CmdletBinding()]
param([Parameter(Mandatory)][string]$ModuleDirectory)

$ErrorActionPreference = 'Stop'
$root = Split-Path $PSScriptRoot
$versions = & "$root/update-version.ps1" -Check
$env:TON_MODULE_MANIFEST = Join-Path $ModuleDirectory 'DevPossible.Ton.psd1'
Import-Module Pester -RequiredVersion 5.7.1 -ErrorAction Stop
$manifest = Test-ModuleManifest -Path $env:TON_MODULE_MANIFEST
if ($manifest.Name -cne 'DevPossible.Ton' -or $manifest.Version.ToString() -cne $versions.Version.Split('-')[0]) {
    throw 'Unexpected PowerShell module identity.'
}

$config = New-PesterConfiguration
$config.Run.Path = "$root/tests/PowerShell"
$config.Run.PassThru = $true
$config.Output.Verbosity = 'Detailed'
$config.CodeCoverage.Enabled = $true
$config.CodeCoverage.Path = "$ModuleDirectory/DevPossible.Ton.psm1"
$config.CodeCoverage.OutputPath = "$ModuleDirectory/coverage.xml"
$config.CodeCoverage.CoveragePercentTarget = 80
$result = Invoke-Pester -Configuration $config
if ($result.Result -ne 'Passed' -or !$result.PassedCount -or $result.PassedCount -ne $result.TotalCount) {
    throw 'Expected all PowerShell tests to run and pass.'
}
if ($result.CodeCoverage.CoveragePercent -lt 80) { throw 'PowerShell module coverage below 80%.' }
