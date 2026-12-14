#Requires -Version 7.0
<#
.SYNOPSIS
    Exercise release derivation against isolated, disposable Git history.
.DESCRIPTION
    Run with pwsh -NoProfile -File tests/integration/Test-ReleaseVersion.ps1.
    No remote, package registry or credentials are required.
#>
[CmdletBinding()]
param()

$ErrorActionPreference = 'Stop'
$source = Join-Path $PSScriptRoot '../../scripts'
$tempRoot = [IO.Path]::GetFullPath([IO.Path]::GetTempPath())
$fixture = Join-Path $tempRoot "ton-release-$([guid]::NewGuid())"
$checks = 0

function Invoke-FixtureGit {
    param([string[]]$Arguments)
    $output = & git -C $fixture @Arguments
    if ($LASTEXITCODE -ne 0) {
        throw "Git fixture failed ($LASTEXITCODE) running git $($Arguments -join ' ')."
    }
    return $output
}

function Invoke-FixtureCommit {
    param([string]$Subject, [string]$Body = 'Exercise the release version calculation.', [switch]$NoTicket)
    $options = @('commit', '--quiet', '--allow-empty', '-m', $Subject, '-m', $Body)
    if (!$NoTicket) { $options += '-m', 'TON-1' }
    Invoke-FixtureGit $options
}

function Assert-Release {
    param([string]$Version, [string]$BaseTag, [string]$Bump, [hashtable]$Options = @{})
    $result = & ./scripts/Get-ReleaseVersion.ps1 @Options
    if (@($result).Count -ne 1 -or $result.Version -cne $Version -or
        $result.BaseTag -cne $BaseTag -or $result.Bump -cne $Bump) {
        $actual = $result | ConvertTo-Json -Compress
        throw "Expected version $Version from $BaseTag ($Bump), got $actual."
    }
    $script:checks++
}

function Assert-ReleaseFailure {
    param([string]$Case, [string]$Pattern, [hashtable]$Options = @{})
    try {
        $null = & ./scripts/Get-ReleaseVersion.ps1 @Options
    } catch {
        if ($_.Exception.Message -notmatch $Pattern) {
            throw "Wrong error for $Case. $($_.Exception.Message)"
        }
        $script:checks++
        return
    }
    throw "Release derivation unexpectedly accepted $Case."
}

function Assert-PackageRelease {
    param([string]$Channel, [string]$Version, [string]$PythonVersion, [string]$GalleryVersion, [string]$Previous)
    $null = & ./update-version.ps1 -Channel $Channel
    $checked = & ./update-version.ps1 -Check -FromCommits -CompareTo $Previous
    if ($checked.Version -cne $Version -or $checked.PythonVersion -cne $PythonVersion) {
        throw "Expected $Version and Python $PythonVersion, got $($checked.Version) and $($checked.PythonVersion)."
    }
    if ($checked.GalleryVersion -cne $GalleryVersion) {
        throw "Expected Gallery version $GalleryVersion, got $($checked.GalleryVersion)."
    }
    $script:checks++
}

function Assert-PackageFailure {
    param([string[]]$Files, [hashtable]$Options, [string]$Pattern)
    $before = (Get-FileHash -LiteralPath $Files).Hash
    try {
        $null = & ./update-version.ps1 @Options
    } catch {
        if ($_.Exception.Message -notmatch $Pattern) { throw }
        $after = (Get-FileHash -LiteralPath $Files).Hash
        if (($before -join ',') -cne ($after -join ',')) {
            throw 'A rejected release changed one or more package files.'
        }
        $script:checks++
        return
    }
    throw "Expected a failed update matching $Pattern."
}

function Test-PackageSynchronization {
    $files = @(
        'version.json',
        'src/CSharp/DevPossible.Ton/DevPossible.Ton.csproj',
        'src/CSharp/DevPossible.Ton/README.md',
        'src/JavaScript/devpossible-ton/package.json',
        'src/JavaScript/devpossible-ton/package-lock.json',
        'src/Python/devpossible_ton/setup.py',
        'src/Rust/Cargo.toml',
        'src/Rust/Cargo.lock',
        'tests/e2e/rust/Cargo.lock'
    )
    $config = 'src/Python/devpossible_ton/pyproject.toml'
    foreach ($file in $files + @($config, 'update-version.ps1', 'scripts/Sync-RustVersion.ps1', 'scripts/Test-ReleaseTag.ps1')) {
        $destination = Join-Path $fixture $file
        New-Item -ItemType Directory -Force -Path (Split-Path -Parent $destination) | Out-Null
        Copy-Item -LiteralPath (Join-Path $source "../$file") -Destination $destination
    }
    $before = (Get-FileHash -LiteralPath $config).Hash
    Assert-PackageRelease -Channel alpha -Version '0.2.0-alpha.1' -PythonVersion '0.2.0a1' -GalleryVersion '0.2.0-alpha1' -Previous '0.1.8'
    Assert-PackageFailure -Files $files -Options @{ Version = '9.9.9' } -Pattern 'commit history'
    Assert-PackageRelease -Channel beta -Version '0.2.0-beta.1' -PythonVersion '0.2.0b1' -GalleryVersion '0.2.0-beta1' -Previous '0.2.0-alpha.1'
    Assert-PackageRelease -Channel rc -Version '0.2.0-rc.1' -PythonVersion '0.2.0rc1' -GalleryVersion '0.2.0-rc1' -Previous '0.2.0-beta.1'
    Assert-PackageRelease -Channel stable -Version '0.2.0' -PythonVersion '0.2.0' -GalleryVersion '0.2.0' -Previous '0.2.0-rc.1'

    # Fail after npm has updated its two files. Rollback must restore all
    # nine inputs, including the malformed lockfile supplied here.
    Set-Content -LiteralPath 'src/Rust/Cargo.lock' -Value 'version = 4'
    Assert-PackageFailure -Files $files -Options @{ Channel = 'alpha' } -Pattern 'src/Rust/Cargo.lock'
    if ((Get-FileHash -LiteralPath $config).Hash -cne $before) { throw 'Python project settings changed.' }
    Copy-Item -LiteralPath (Join-Path $source '../src/Rust/Cargo.lock') -Destination src/Rust/Cargo.lock
    $null = & ./update-version.ps1 -Channel alpha
    Invoke-FixtureGit (@('add', '--') + $files)
    Invoke-FixtureCommit 'chore(release): prepare the alpha'
    Invoke-FixtureGit @('tag', '-a', 'v0.2.0-alpha.1', '-m', 'Alpha')
    $verified = & ./scripts/Test-ReleaseTag.ps1 -Tag v0.2.0-alpha.1
    if ($verified.Version -cne '0.2.0-alpha.1') { throw 'Release tag verification failed.' }
    $script:checks++
    Invoke-FixtureGit @('tag', 'v0.2.0-alpha.2')
    try {
        $null = & ./scripts/Test-ReleaseTag.ps1 -Tag v0.2.0-alpha.2
        throw 'Unexpected acceptance of a mismatched release tag.'
    } catch {
        if ($_.Exception.Message -notmatch 'does not match the calculated release') { throw }
        $script:checks++
    }
    Invoke-FixtureGit @('tag', '-d', 'v0.2.0-alpha.2') | Out-Null
}

# Prevent Git variables inherited from a hook from redirecting fixture operations
# to another worktree or index. Disable user signing settings and global hooks.
$environment = @{}
$variables = @(
    'GIT_DIR', 'GIT_WORK_TREE', 'GIT_INDEX_FILE', 'GIT_OBJECT_DIRECTORY',
    'GIT_ALTERNATE_OBJECT_DIRECTORIES', 'GIT_COMMON_DIR', 'GIT_CONFIG_COUNT',
    'GIT_CONFIG_PARAMETERS', 'GIT_CONFIG_GLOBAL', 'GIT_CONFIG_NOSYSTEM', 'npm_config_offline'
)
New-Item -ItemType Directory -Path $fixture | Out-Null
Push-Location -LiteralPath $fixture
try {
    foreach ($name in $variables) {
        $environment[$name] = [Environment]::GetEnvironmentVariable($name)
        if ($null -ne $environment[$name]) { Remove-Item -LiteralPath "Env:$name" }
    }
    $env:GIT_CONFIG_NOSYSTEM = '1'
    $env:npm_config_offline = 'true'
    $env:GIT_CONFIG_GLOBAL = Join-Path $fixture 'empty.gitconfig'
    Invoke-FixtureGit @('init', '--quiet', '--initial-branch=main')
    Invoke-FixtureGit @('config', 'user.name', 'Release Test')
    Invoke-FixtureGit @('config', 'user.email', 'release-test@example.invalid')
    Invoke-FixtureGit @('config', 'core.hooksPath', '.no-hooks')
    New-Item -ItemType Directory -Path scripts | Out-Null
    foreach ($name in 'Get-ReleaseVersion.ps1', 'Test-CommitMessage.ps1') {
        Copy-Item -LiteralPath (Join-Path $source $name) -Destination scripts
    }
    Invoke-FixtureGit @('add', '--', 'scripts/Get-ReleaseVersion.ps1', 'scripts/Test-CommitMessage.ps1')
    Invoke-FixtureCommit 'build(release): establish the baseline'
    Assert-ReleaseFailure -Case 'history with no release tag' -Pattern 'tag|baseline'
    Invoke-FixtureGit @('tag', '-a', 'v0.1.8', '-m', 'Initial release')
    # Detect accidental expansion of tag wildcards by PowerShell on Linux.
    Set-Content -LiteralPath version.json -Value '{}'
    Assert-Release -Version '0.1.8' -BaseTag 'v0.1.8' -Bump 'none' -Options @{ Channel = 'auto' }

    # A tag on a different branch and a Go submodule tag must not become the base.
    Invoke-FixtureGit @('switch', '-q', '-c', 'other')
    Invoke-FixtureCommit 'feat(other): prepare an unrelated release'
    Invoke-FixtureGit @('tag', 'v99.0.0')
    Invoke-FixtureGit @('switch', '-q', 'main')
    Invoke-FixtureCommit 'docs(parser): explain literal keys'
    Invoke-FixtureGit @('tag', 'src/Go/v90.0.0')
    Assert-Release -Version '0.1.8' -BaseTag 'v0.1.8' -Bump 'none'
    Assert-ReleaseFailure -Case 'unreachable explicit base' -Pattern 'reachable|ancestor|history' -Options @{ BaseTag = 'v99.0.0' }
    Assert-ReleaseFailure -Case 'nonexistent explicit base' -Pattern 'tag|base|revision' -Options @{ BaseTag = 'v8.7.6' }

    # Only actual merge commits are exempt from the conventional message policy.
    Invoke-FixtureGit @('switch', '-q', '-c', 'bad-subject')
    Invoke-FixtureCommit 'update parser'
    Assert-ReleaseFailure -Case 'malformed subject' -Pattern 'conventional|subject|format|commit'
    Invoke-FixtureGit @('switch', '-q', '-c', 'bad-ticket', 'main')
    Invoke-FixtureCommit 'fix(parser): reject invalid assignments' -NoTicket
    Assert-ReleaseFailure -Case 'missing ticket' -Pattern 'TON-|ticket|issue'
    Invoke-FixtureGit @('switch', '-q', 'main')

    Invoke-FixtureCommit 'perf(parser): reduce token allocations'
    $perf = Invoke-FixtureGit @('rev-parse', 'HEAD')
    Assert-Release -Version '0.1.9' -BaseTag 'v0.1.8' -Bump 'patch'
    Invoke-FixtureGit @('switch', '-q', '-c', 'feature')
    Invoke-FixtureCommit 'feat(parser): add an assignment form'
    Invoke-FixtureGit @('switch', '-q', 'main')
    Invoke-FixtureGit @('merge', '--quiet', '--no-ff', 'feature', '-m', "Merge branch 'feature'")
    Invoke-FixtureCommit 'fix(parser): handle missing separators'
    Assert-Release -Version '0.2.0' -BaseTag 'v0.1.8' -Bump 'minor'
    Assert-Release -Version '0.2.0-alpha.1' -BaseTag 'v0.1.8' -Bump 'minor' -Options @{ Channel = 'alpha' }
    Test-PackageSynchronization
    Assert-Release -Version '0.1.9' -BaseTag 'v0.1.8' -Bump 'patch' -Options @{ Revision = $perf }
    Assert-Release -Version '0.2.0-alpha.1' -BaseTag 'v0.1.8' -Bump 'minor' -Options @{ Channel = 'alpha'; ExcludeCurrentTag = $true }
    Assert-Release -Version '0.2.0-alpha.1' -BaseTag 'v0.2.0-alpha.1' -Bump 'none' -Options @{ Channel = 'auto' }
    Assert-Release -Version '0.2.0' -BaseTag 'v0.2.0-alpha.1' -Bump 'none' -Options @{ Channel = 'stable' }

    Invoke-FixtureCommit 'fix(parser): preserve trailing comments'
    Assert-Release -Version '0.2.0-alpha.2' -BaseTag 'v0.2.0-alpha.1' -Bump 'patch'
    Invoke-FixtureCommit 'feat(parser): support escaped key names'
    Assert-Release -Version '0.2.0-alpha.2' -BaseTag 'v0.2.0-alpha.1' -Bump 'minor'
    Assert-Release -Version '0.2.0' -BaseTag 'v0.1.8' -Bump 'minor' -Options @{ BaseTag = 'v0.1.8'; Channel = 'stable' }
    Assert-Release -Version '0.2.0-beta.1' -BaseTag 'v0.2.0-alpha.1' -Bump 'minor' -Options @{ Channel = 'beta' }
    Invoke-FixtureGit @('tag', 'v0.2.0-beta.1')
    Invoke-FixtureCommit 'fix(parser): improve diagnostics'
    Assert-Release -Version '0.2.0-beta.2' -BaseTag 'v0.2.0-beta.1' -Bump 'patch'
    Assert-Release -Version '0.2.0-rc.1' -BaseTag 'v0.2.0-beta.1' -Bump 'patch' -Options @{ Channel = 'rc' }
    Invoke-FixtureGit @('tag', 'v0.2.0-rc.1')
    Assert-ReleaseFailure -Case 'return to an earlier channel' -Pattern 'back|earlier' -Options @{ Channel = 'alpha' }
    Assert-Release -Version '0.2.0' -BaseTag 'v0.2.0-rc.1' -Bump 'none' -Options @{ Channel = 'stable' }

    Invoke-FixtureGit @('switch', '-q', '-c', 'breaking', 'v0.2.0-alpha.1')
    Invoke-FixtureCommit 'feat(parser)!: remove legacy assignment support'
    Assert-Release -Version '1.0.0-alpha.1' -BaseTag 'v0.2.0-alpha.1' -Bump 'major'
    Invoke-FixtureGit @('switch', '-q', '-c', 'breaking-footer', 'v0.1.8')
    Invoke-FixtureCommit 'fix(parser): replace the previous syntax' 'BREAKING CHANGE: Legacy input is no longer accepted.'
    Assert-Release -Version '1.0.0' -BaseTag 'v0.1.8' -Bump 'major'
    Write-Output "Passed $checks isolated release version checks."
} finally {
    Pop-Location
    foreach ($name in $environment.Keys) {
        if ($null -ne $environment[$name]) { Set-Item -LiteralPath "Env:$name" -Value $environment[$name] }
        elseif (Test-Path -LiteralPath "Env:$name") { Remove-Item -LiteralPath "Env:$name" }
    }
    $resolved = (Resolve-Path -LiteralPath $fixture).ProviderPath
    if ($resolved -ne $fixture -or [IO.Path]::GetRelativePath($tempRoot, $resolved) -notmatch '^ton-release-[0-9a-f-]{36}$') {
        throw "Unexpected release fixture location $resolved."
    }
    Remove-Item -LiteralPath $resolved -Recurse -Force
}
