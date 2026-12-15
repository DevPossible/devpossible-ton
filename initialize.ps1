#Requires -Version 7.0
<#
.SYNOPSIS
    Restore TON's local dependencies. Use -Python to select the interpreter for a new .venv.
.DESCRIPTION
    The platform SDKs are prerequisites. This script only installs dependencies inside the
    checkout and toolchain caches. Other root scripts dot-source the shared helpers below.
#>
[CmdletBinding()]
param(
    [Alias('Python')][string]$Interpreter,
    [Alias('Language')][ValidateSet('All', 'CSharp', 'JavaScript', 'Python', 'Go', 'Rust')]
    [string]$InitializeLanguage = 'All'
)

function Invoke-TonCommand {
    param([string]$Program, [string[]]$Arguments)

    Write-Verbose "$Program $($Arguments -join ' ')"
    & $Program @Arguments
    if ($LASTEXITCODE -ne 0) {
        throw "$Program $($Arguments -join ' ') failed with exit code $LASTEXITCODE."
    }
}

function Get-TonPythonPath {
    $relative = if ($IsWindows) { '.venv/Scripts/python.exe' } else { '.venv/bin/python' }
    return Join-Path $PSScriptRoot $relative
}

function Get-TonLanguage {
    param([string]$Selection)
    $projects = [ordered]@{
        CSharp     = 'src/CSharp/DevPossible.Ton/DevPossible.Ton.csproj'
        JavaScript = 'src/JavaScript/devpossible-ton/package.json'
        Python     = 'src/Python/devpossible_ton/pyproject.toml'
        Go         = 'src/Go/go.mod'
        Rust       = 'src/Rust/Cargo.toml'
    }
    foreach ($name in $projects.Keys) {
        if ($Selection -notin @('All', $name)) { continue }
        if (Test-Path -LiteralPath (Join-Path $PSScriptRoot $projects[$name]) -PathType Leaf) {
            $name
        } else {
            throw "Missing $($projects[$name])."
        }
    }
}

if ($MyInvocation.InvocationName -eq '.') { return }

$ErrorActionPreference = 'Stop'
Push-Location -LiteralPath $PSScriptRoot
try {
    foreach ($name in Get-TonLanguage $InitializeLanguage) {
        Write-Output "Initializing $name"
        switch ($name) {
            CSharp {
                foreach ($project in 'DevPossible.Ton.Tests', 'DevPossible.Ton.Samples') {
                    Invoke-TonCommand dotnet @('restore', "src/CSharp/$project")
                }
            }
            JavaScript {
                Invoke-TonCommand npm @('--prefix', 'src/JavaScript/devpossible-ton', 'ci')
                Invoke-TonCommand npm @('--prefix', 'src/JavaScript/devpossible-ton-vscode', 'ci')
            }
            Python {
                $venv = Get-TonPythonPath
                if (!(Test-Path -LiteralPath $venv)) {
                    if ($Interpreter) {
                        Invoke-TonCommand $Interpreter @('-m', 'venv', '.venv')
                    } elseif (Get-Command python3.12 -ErrorAction SilentlyContinue) {
                        Invoke-TonCommand python3.12 @('-m', 'venv', '.venv')
                    } elseif ($IsWindows -and (Get-Command py -ErrorAction SilentlyContinue)) {
                        Invoke-TonCommand py @('-3.12', '-m', 'venv', '.venv')
                    } elseif (Get-Command uv -ErrorAction SilentlyContinue) {
                        Invoke-TonCommand uv @('venv', '--python', '3.12', '--seed', '.venv')
                    } else {
                        Invoke-TonCommand python3 @('-m', 'venv', '.venv')
                    }
                }
                Invoke-TonCommand $venv @('--version')
                # 30.x imports list[str], which requires Python 3.9.
                Invoke-TonCommand $venv @('-m', 'pip', 'install', 'build', 'wheel', 'setuptools>=61',
                    "gherkin-official==29.0.0; python_version < '3.9'",
                    "gherkin-official; python_version >= '3.9'", '-e', './src/Python/devpossible_ton[dev]')
            }
            Go {
                Invoke-TonCommand go @('-C', 'src/Go', 'mod', 'download')
            }
            Rust {
                Invoke-TonCommand cargo @('fetch', '--locked', '--manifest-path', 'src/Rust/Cargo.toml')
            }
        }
    }

    if (Test-Path -LiteralPath '.git') {
        $localHooks = Invoke-TonCommand git @('rev-parse', '--git-common-dir')
        $markers = @{
            'pre-commit' = '# aa-sdlc: feature files'
            'commit-msg' = '# aa-sdlc: conventional commits'
        }
        foreach ($name in $markers.Keys) {
            $hook = Invoke-TonCommand git @('rev-parse', '--git-path', "hooks/$name")
            $default = Join-Path $localHooks "hooks/$name"
            $folder = Split-Path -Parent $hook
            $existing = Get-Item -LiteralPath $hook -Force -ErrorAction SilentlyContinue
            $directory = Get-Item -LiteralPath $folder -Force -ErrorAction SilentlyContinue
            # Migrate only the exact, unmodified aa init 0.6.0 hook. Keep it for older worktrees.
            $stock = $name -eq 'commit-msg' -and $existing -and !$existing.PSIsContainer -and
                !$existing.LinkType -and (Get-FileHash -LiteralPath $hook).Hash -eq
                    'A397A976A3FEA29E90C742C594CE436967DC6A2C39DEE9C0CF2C68DC1A0950C0'
            if (([IO.Path]::GetFullPath($hook, $PSScriptRoot) -cne [IO.Path]::GetFullPath($default, $PSScriptRoot)) -or
                ($directory -and ($directory.Attributes -band [IO.FileAttributes]::ReparsePoint)) -or
                (!$stock -and $existing -and ($existing.PSIsContainer -or $existing.LinkType -or
                    !(Select-String -LiteralPath $hook -SimpleMatch $markers[$name] -Quiet)))) {
                Write-Warning "Kept custom Git hook configuration for $name."
                continue
            }
            New-Item -ItemType Directory -Path $folder -Force | Out-Null
            if ($stock) {
                [IO.File]::Copy($existing.FullName, "$($existing.FullName).aa-original", $false)
            }
            Copy-Item -LiteralPath ".githooks/$name" -Destination $hook
            if (!$IsWindows) { Invoke-TonCommand chmod @('+x', $hook) }
        }
    }
} finally {
    Pop-Location
}
