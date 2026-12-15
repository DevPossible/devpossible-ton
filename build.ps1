#Requires -Version 7.0
<#
.SYNOPSIS
    Build the TON libraries. Run initialize.ps1 once to restore local dependencies.
.DESCRIPTION
    -Version asserts the expected repository version. This script never bumps versions.
    -Lint adds source checks. -SkipTests omits building the C# test project.
    -Clean removes project-local build products before rebuilding.
    Use test.ps1 to execute tests and pack.ps1 to collect local distributables.
#>
[CmdletBinding()]
param(
    [ValidateSet('Debug', 'Release')][string]$Configuration = 'Release',
    [string]$Version,
    [switch]$Clean,
    [switch]$SkipTests,
    [switch]$Lint
)

$ErrorActionPreference = 'Stop'
. "$PSScriptRoot/initialize.ps1"

Push-Location -LiteralPath $PSScriptRoot
try {
    $versions = & ./update-version.ps1 -Check
    if ($Version -and $versions.Version -cne $Version) {
        throw "Expected version $Version but found $($versions.Version)."
    }
    Write-Output "Building TON $($versions.Version) ($Configuration)"
    Invoke-TonCommand pwsh @('-NoProfile', '-NonInteractive', '-File', 'scripts/Test-Requirements.ps1')

    if ($Clean) {
        foreach ($folder in 'src/JavaScript/devpossible-ton/dist', 'src/Python/devpossible_ton/dist',
            'src/Python/devpossible_ton/build') {
            if (Test-Path -LiteralPath $folder) {
                $resolved = Get-Item -LiteralPath $folder -Force
                if (!$resolved.PSIsContainer -or $resolved.LinkType -or $resolved.FullName -ne (Join-Path $PSScriptRoot $folder)) {
                    throw "Unexpected output directory $folder."
                }
                Remove-Item -LiteralPath $resolved.FullName -Recurse -Force
            }
        }
    }

    foreach ($name in Get-TonLanguage All) {
        Write-Output "Building $name"
        switch ($name) {
            CSharp {
                $projects = @('DevPossible.Ton', 'DevPossible.Ton.Samples')
                if (!$SkipTests) { $projects += 'DevPossible.Ton.Tests' }
                foreach ($project in $projects) {
                    $path = "src/CSharp/$project"
                    if ($Clean) { Invoke-TonCommand dotnet @('clean', $path, '-c', $Configuration) }
                    Invoke-TonCommand dotnet @('build', $path, '-c', $Configuration, '--no-restore')
                }
                if ($Lint) {
                    Invoke-TonCommand dotnet @('format', 'src/CSharp/DevPossible.Ton', '--no-restore', '--verify-no-changes')
                }
            }
            JavaScript {
                $prefix = 'src/JavaScript/devpossible-ton'
                if ($Lint) { Invoke-TonCommand npm @('--prefix', $prefix, 'run', 'lint') }
                Invoke-TonCommand npm @('--prefix', $prefix, 'run', 'build')
                Invoke-TonCommand npm @('--prefix', 'src/JavaScript/devpossible-ton-vscode', 'run', 'build')
            }
            Python {
                Push-Location -LiteralPath 'src/Python/devpossible_ton'
                try {
                    $venv = Get-TonPythonPath
                    if ($Lint) {
                        Invoke-TonCommand $venv @('-m', 'black', '--check', 'devpossible_ton')
                        Invoke-TonCommand $venv @('-m', 'flake8', 'devpossible_ton', '--max-line-length=100', '--extend-ignore=E203,W503')
                        Invoke-TonCommand $venv @('-m', 'mypy', 'devpossible_ton')
                    }
                    Invoke-TonCommand $venv @('-m', 'build', '--no-isolation')
                } finally {
                    Pop-Location
                }
            }
            Go {
                Push-Location -LiteralPath 'src/Go'
                try {
                    if ($Lint) {
                        $unformatted = Invoke-TonCommand gofmt @('-l', '.')
                        if ($unformatted) { throw "Run gofmt on $($unformatted -join ', ')." }
                        Invoke-TonCommand go @('vet', './...')
                    }
                    $flags = @('build', '-mod=readonly')
                    if ($Clean) { $flags += '-a' }
                    Invoke-TonCommand go ($flags + './...')
                } finally {
                    Pop-Location
                }
            }
            Rust {
                Push-Location -LiteralPath 'src/Rust'
                try {
                    if ($Clean) { Invoke-TonCommand cargo @('clean') }
                    if ($Lint) {
                        Invoke-TonCommand cargo @('fmt', '--all', '--check')
                        Invoke-TonCommand cargo @('clippy', '--locked', '--all-targets', '--', '-D', 'warnings')
                    }
                    $flags = @('build', '--locked')
                    if ($Configuration -eq 'Release') { $flags += '--release' }
                    Invoke-TonCommand cargo $flags
                } finally {
                    Pop-Location
                }
            }
        }
    }
} finally {
    Pop-Location
}
