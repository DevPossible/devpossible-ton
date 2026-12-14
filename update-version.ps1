#Requires -Version 7.0
<#
.SYNOPSIS
    Derive TON package versions from Conventional Commits, or verify with -Check.
.DESCRIPTION
    -Check is read-only. -CompareTo enforces a strict increase for a release.
    -FromCommits also verifies the release calculation during -Check.
    -Version asserts the expected result. Use -Channel to choose a prerelease.
    -Commit requires a ticket, an unchanged index and clean target files.
#>
[CmdletBinding()]
param(
    [string]$Version,
    [ValidateSet('auto', 'stable', 'alpha', 'beta', 'rc')][string]$Channel = 'auto',
    [switch]$Check,
    [switch]$FromCommits,
    [switch]$ExcludeCurrentTag,
    [string]$CompareTo,
    [ValidatePattern('^TON-[1-9][0-9]*$')][string]$Ticket,
    [switch]$Commit
)
$ErrorActionPreference = 'Stop'

function Get-TonVersion([string]$Value) {
    # Limit releases to versions with unambiguous NuGet, npm and PyPI spellings.
    $number = '(?:0|[1-9][0-9]*)'
    if ($Value -cnotmatch "\A(?<base>$number\.$number\.$number)(?:-(?<stage>alpha|beta|rc)(?:\.(?<seq>[1-9][0-9]*))?)?\z") {
        throw 'Expected major.minor.patch with optional -alpha, -beta or -rc and positive .N suffix.'
    }
    $py = $Matches.base
    if ($Matches.stage) {
        $py += @{alpha='a'; beta='b'; rc='rc'}[$Matches.stage]
        $py += if ($Matches.seq) { $Matches.seq } else { '0' }
    }
    # Gallery labels use alpha1, beta1 and rc1 instead of dotted suffixes.
    $gallery = $Value -replace '-(alpha|beta|rc)\.', '-$1'
    [PSCustomObject]@{ Version = $Value; PythonVersion = $py; GalleryVersion = $gallery }
}

function Assert-TonVersion([string]$Path, [string]$Actual, [string]$Expected) {
    if ($Actual -cne $Expected) {
        throw "Version mismatch in $Path. Expected $Expected, found '$Actual'."
    }
}

Push-Location -LiteralPath $PSScriptRoot
try {
    $cs = 'src/CSharp/DevPossible.Ton/DevPossible.Ton.csproj'
    $doc = 'src/CSharp/DevPossible.Ton/README.md'
    $js = 'src/JavaScript/devpossible-ton'
    $py = 'src/Python/devpossible_ton/setup.py'
    $paths = @('version.json', $cs, $doc, "$js/package.json", "$js/package-lock.json", $py,
        'src/Rust/Cargo.toml', 'src/Rust/Cargo.lock', 'tests/e2e/rust/Cargo.lock')
    $text = @{}
    foreach ($path in $paths) { $text[$path] = Get-Content -Raw -LiteralPath $path }
    $current = Get-TonVersion ($text['version.json'] | ConvertFrom-Json).library_version
    $setupPattern = '(?m)\bversion\s*=\s*"([^"]+)"'
    $docPattern = '(?<=<PackageReference Include="DevPossible\.Ton" Version=")[^"]+'
    if ([regex]::Matches($text[$py], $setupPattern).Count -ne 1) {
        throw "Expected exactly one package version in $py."
    }
    if ($ExcludeCurrentTag -and !($Check -and $FromCommits)) {
        throw '-ExcludeCurrentTag requires -Check -FromCommits.'
    }
    if (!$Check -or $FromCommits) {
        if ($Channel -eq 'auto' -and ($Check -or $Version)) {
            $expected = if ($Version) { $Version } else { $current.Version }
            $Channel = if ($expected -cmatch '-(alpha|beta|rc)\b') { $Matches[1] } else { 'stable' }
        }
        $plan = & ./scripts/Get-ReleaseVersion.ps1 -Channel $Channel -ExcludeCurrentTag:$ExcludeCurrentTag
        if ($Version) { Assert-TonVersion -Path 'commit history' -Actual $Version -Expected $plan.Version }
        if ($plan.Tag -ceq $plan.BaseTag) {
            throw "No releasable changes since $($plan.BaseTag)."
        }
        $Version = $plan.Version
    }
    if ($Check) {
        if ($Commit) { throw '-Check cannot commit.' }
        if ($Version) { Assert-TonVersion -Path 'version.json' -Actual $current.Version -Expected $Version }
        if ($CompareTo) {
            $previous = Get-TonVersion $CompareTo
            if ([semver]$current.Version -le [semver]$previous.Version) {
                throw "Release $($current.Version) must be newer than $CompareTo."
            }
        }
        $project = ([xml]$text[$cs]).Project.PropertyGroup
        Assert-TonVersion -Path "$cs Version" -Actual $project.Version -Expected $current.Version
        Assert-TonVersion -Path "$cs PackageVersion" -Actual $project.PackageVersion -Expected $current.Version
        Assert-TonVersion -Path $doc -Actual ([regex]::Match($text[$doc], $docPattern).Value) -Expected $current.Version
        $package = $text["$js/package.json"] | ConvertFrom-Json
        $lock = $text["$js/package-lock.json"] | ConvertFrom-Json -AsHashtable
        Assert-TonVersion -Path "$js/package.json" -Actual $package.version -Expected $current.Version
        Assert-TonVersion -Path "$js/package-lock.json" -Actual $lock.version -Expected $current.Version
        Assert-TonVersion -Path 'npm lock root' -Actual $lock.packages[''].version -Expected $current.Version
        Assert-TonVersion -Path $py -Actual ([regex]::Match($text[$py], $setupPattern).Groups[1].Value) -Expected $current.PythonVersion
        & ./scripts/Sync-RustVersion.ps1 -Check -Version $current.Version
        return $current
    }

    if ($CompareTo) { throw '-CompareTo requires -Check.' }
    $target = Get-TonVersion $Version
    if ($Commit) {
        if ($Ticket -cnotmatch '^TON-[1-9][0-9]*$') { throw '-Commit requires -Ticket TON-<number>.' }
        $changed = git status --porcelain -- @paths
        if ($LASTEXITCODE -ne 0 -or $changed) { throw 'Commit requires clean version files.' }
        git diff --cached --quiet
        if ($LASTEXITCODE -ne 0) { throw 'Commit requires an empty index.' }
    }

    $new = @{
        'version.json' = $text['version.json'] -replace '("library_version"\s*:\s*")[^"]+', ('${1}' + $Version)
        $doc = $text[$doc] -replace $docPattern, $Version
        $py = $text[$py] -replace $setupPattern, ('version="' + $target.PythonVersion + '"')
        $cs = $text[$cs] -replace '(?<=<Version>)[^<]+', $Version -replace '(?<=<PackageVersion>)[^<]+', $Version
    }
    try {
        # npm owns both the manifest and the lockfile. Never run package hooks here.
        $npmArguments = @('--prefix', $js, 'version', $Version, '--no-git-tag-version',
            '--ignore-scripts', '--allow-same-version')
        npm @npmArguments
        if ($LASTEXITCODE -ne 0) { throw 'npm version failed.' }
        & ./scripts/Sync-RustVersion.ps1 -Version $Version
        foreach ($path in $new.Keys) {
            Set-Content -LiteralPath $path -Value $new[$path] -NoNewline -Encoding utf8NoBOM
        }
        & $PSCommandPath -Check -Version $Version
    }
    catch {
        foreach ($path in $paths) {
            Set-Content -LiteralPath $path -Value $text[$path] -NoNewline -Encoding utf8NoBOM
        }
        throw
    }

    if ($Commit) {
        git add -- @paths
        if ($LASTEXITCODE -ne 0) { throw 'Failed to stage version files.' }
        git diff --cached --check -- @paths
        if ($LASTEXITCODE -ne 0) { throw 'Staged version changes failed git diff --check.' }
        git commit -m "chore(release): set package version to $Version" -m $Ticket -- @paths
        if ($LASTEXITCODE -ne 0) { throw 'Version commit failed.' }
    }
}
finally { Pop-Location }
