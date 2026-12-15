#Requires -Version 7.0
<#
.SYNOPSIS
    Run the TON test suites with their native reporters. Run initialize.ps1 first.
.DESCRIPTION
    All runs each runtime's entire suite, then the package and cross-language probes.
    Unit excludes integration cases. Integration runs those cases in isolation.
    E2E exercises built packages and cross-language interoperability together.
    A language or name filter selects runtime tests only. Filters use the native
    test runner syntax. Coverage invokes each runner's coverage mode.
#>
[CmdletBinding()]
param(
    [ValidateSet('All', 'CSharp', 'JavaScript', 'Python', 'Go', 'Rust')][string]$Language = 'All',
    [ValidateSet('All', 'Unit', 'Integration', 'E2E')][string]$Tier = 'All',
    [ValidateSet('Debug', 'Release')][string]$Configuration = 'Release',
    [switch]$Coverage,
    [string]$Filter,
    [switch]$FailFast
)

$ErrorActionPreference = 'Stop'
. "$PSScriptRoot/initialize.ps1"

function Invoke-TonTest {
    param([string]$Runtime)
    $detailed = $VerbosePreference -eq 'Continue'
    switch ($Runtime) {
        CSharp {
            $flags = @('test', 'src/CSharp/DevPossible.Ton.Tests', '-c', $Configuration, '--no-restore')
            $selection = switch ($Tier) {
                Unit        { 'FullyQualifiedName!~.Integration.' }
                Integration { 'FullyQualifiedName~.Integration.' }
            }
            if ($Filter) {
                $expression = if ($Filter -match '[=~]') { $Filter } else { "FullyQualifiedName~$Filter" }
                $selection = if ($selection) { "$selection&($expression)" } else { $expression }
            }
            if ($selection) { $flags += '--filter', $selection }
            if ($Coverage) { $flags += '--collect:XPlat Code Coverage' }
            if ($detailed) { $flags += '--logger', 'console;verbosity=detailed' }
            $flags += '--', 'RunConfiguration.TreatNoTestsAsError=true'
            Invoke-TonCommand dotnet $flags
        }
        JavaScript {
            $flags = @('--prefix', 'src/JavaScript/devpossible-ton', 'test', '--', '--runInBand')
            if ($Tier -eq 'Unit') { $flags += '--testPathIgnorePatterns=tests/integration/' }
            if ($Tier -eq 'Integration') { $flags += '--testPathPattern=tests/integration/' }
            if ($Filter) { $flags += "--testNamePattern=$Filter" }
            if ($Coverage) { $flags += '--coverage' }
            if ($FailFast) { $flags += '--bail' }
            if ($detailed) { $flags += '--verbose' }
            Invoke-TonCommand npm $flags
            # The VS Code extension has unit tests only here; its editor run is in extension.yml.
            if ($Tier -ne 'Integration' -and !$Filter) {
                Invoke-TonCommand npm @('--prefix', 'src/JavaScript/devpossible-ton-vscode', 'test')
            }
        }
        Python {
            $flags = @('-m', 'pytest')
            $integration = @('tests/test_integration.py', 'tests/test_cli.py', 'tests/test_conformance.py')
            if ($Tier -eq 'Integration') {
                $flags += $integration
            } else {
                $flags += 'tests'
                if ($Tier -eq 'Unit') {
                    foreach ($file in $integration) { $flags += "--ignore=$file" }
                }
            }
            if ($Filter) { $flags += '-k', $Filter }
            if ($Coverage) { $flags += '--cov=devpossible_ton', '--cov-report=term-missing' }
            if ($FailFast) { $flags += '-x' }
            if (!$detailed) { $flags += '-q', '-q' }
            Push-Location -LiteralPath 'src/Python/devpossible_ton'
            try { Invoke-TonCommand (Get-TonPythonPath) $flags } finally { Pop-Location }
        }
        Go {
            $flags = @('-C', 'src/Go', 'test', '-mod=readonly', '-count=1')
            if ($Tier -eq 'Unit') { $flags += '-skip', '^TestIntegration' }
            if ($Tier -eq 'Integration') {
                if ($Filter) { throw 'Use -Tier All to run Go tests with a custom -Filter.' }
                $flags += '-run', '^TestIntegration'
            }
            if ($Filter) { $flags += '-run', $Filter }
            if ($Coverage) { $flags += '-cover' }
            if ($FailFast) { $flags += '-failfast' }
            if ($detailed) { $flags += '-v' }
            Invoke-TonCommand go ($flags + './...')
        }
        Rust {
            $flags = if ($Coverage) { @('llvm-cov') } else { @('test') }
            $flags = @($flags) + '--locked'
            if ($Configuration -eq 'Release') { $flags += '--release' }
            if ($Tier -eq 'Unit') { $flags += '--lib' }
            if ($Tier -eq 'Integration') { $flags += '--test', '*' }
            if (!$FailFast) { $flags += '--no-fail-fast' }
            if ($detailed) { $flags += '--verbose' }
            if ($Filter) { $flags += $Filter }
            Push-Location -LiteralPath 'src/Rust'
            try { Invoke-TonCommand cargo $flags } finally { Pop-Location }
        }
        E2E {
            Invoke-TonCommand npm @('--prefix', 'src/JavaScript/devpossible-ton', 'run', 'test:package')
            if ($Tier -eq 'E2E' -or $Configuration -ne 'Release') {
                Invoke-TonCommand dotnet @('build', 'src/CSharp/DevPossible.Ton', '-c', 'Release', '--no-restore')
            }
            Invoke-TonCommand pwsh @('-NoProfile', '-NonInteractive', '-File', 'scripts/Test-Conformance.ps1', '-SkipBuild')
        }
    }
}

if ($Tier -eq 'E2E' -and ($Language -ne 'All' -or $Filter -or $Coverage)) {
    throw 'The E2E suite spans all runtimes. Run it without -Language, -Filter or -Coverage.'
}
Push-Location -LiteralPath $PSScriptRoot
try {
    Invoke-TonCommand pwsh @('-NoProfile', '-NonInteractive', '-File', 'scripts/Test-Requirements.ps1')
    if ($Tier -in 'All', 'Integration' -and $Language -eq 'All' -and !$Filter) {
        Invoke-TonCommand (Get-TonPythonPath) @('-m', 'unittest', 'discover', '-s', 'tests/integration')
    }
    $suites = @()
    if ($Tier -ne 'E2E') { $suites += Get-TonLanguage $Language }
    if ($Tier -in 'All', 'E2E' -and $Language -eq 'All' -and !$Filter) { $suites += 'E2E' }
    $failed = @()
    foreach ($suite in $suites) {
        Write-Output "Running $suite ($Tier, $Configuration)"
        try {
            Invoke-TonTest $suite
        } catch {
            if ($FailFast) { throw }
            $failed += $suite
            Write-Warning $_.Exception.Message
        }
    }
    if ($failed) { throw "Failed suites: $($failed -join ', ')." }
} finally {
    Pop-Location
}
