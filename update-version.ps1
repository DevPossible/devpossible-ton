#Requires -Version 7.0
<#
.SYNOPSIS
    Increment the TON package patch version, set -Version, or verify with -Check.
.DESCRIPTION
    -Check is read-only. -CompareTo enforces a strict increase for a release.
    -Commit is optional and requires an unchanged index and clean target files.
#>
[CmdletBinding()]
param(
    [string]$Version,
    [switch]$Check,
    [string]$CompareTo,
    [switch]$Commit
)
$ErrorActionPreference = 'Stop'

function Get-TonVersions([string]$Value) {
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
    [PSCustomObject]@{ Version = $Value; PythonVersion = $py }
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
    $paths = @('version.json', $cs, $doc, "$js/package.json", "$js/package-lock.json", $py)
    $text = @{}
    foreach ($path in $paths) { $text[$path] = Get-Content -Raw -LiteralPath $path }
    $current = Get-TonVersions ($text['version.json'] | ConvertFrom-Json).library_version
    $setupPattern = '(?m)\bversion\s*=\s*"([^"]+)"'
    $docPattern = '(?<=<PackageReference Include="DevPossible\.Ton" Version=")[^"]+'
    if ([regex]::Matches($text[$py], $setupPattern).Count -ne 1) {
        throw "Expected exactly one package version in $py."
    }
    if ($Check) {
        if ($Commit) { throw '-Check cannot commit.' }
        if ($Version) { Assert-TonVersion 'version.json' $current.Version $Version }
        if ($CompareTo) {
            $previous = Get-TonVersions $CompareTo
            if ([semver]$current.Version -le [semver]$previous.Version) {
                throw "Release $($current.Version) must be newer than $CompareTo."
            }
        }
        $project = ([xml]$text[$cs]).Project.PropertyGroup
        Assert-TonVersion "$cs Version" $project.Version $current.Version
        Assert-TonVersion "$cs PackageVersion" $project.PackageVersion $current.Version
        Assert-TonVersion $doc ([regex]::Match($text[$doc], $docPattern).Value) $current.Version
        $package = $text["$js/package.json"] | ConvertFrom-Json
        $lock = $text["$js/package-lock.json"] | ConvertFrom-Json -AsHashtable
        Assert-TonVersion "$js/package.json" $package.version $current.Version
        Assert-TonVersion "$js/package-lock.json" $lock.version $current.Version
        Assert-TonVersion 'npm lock root' $lock.packages[''].version $current.Version
        Assert-TonVersion $py ([regex]::Match($text[$py], $setupPattern).Groups[1].Value) $current.PythonVersion
        return $current
    }

    if ($CompareTo) { throw '-CompareTo requires -Check.' }
    if (-not $Version) {
        $old = [semver]$current.Version
        $Version = "$($old.Major).$($old.Minor).$($old.Patch + 1)"
        if ($old.PreReleaseLabel) { $Version += "-$($old.PreReleaseLabel)" }
    }
    $target = Get-TonVersions $Version
    if ($Commit) {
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
        npm --prefix $js version $Version --no-git-tag-version --ignore-scripts --allow-same-version
        if ($LASTEXITCODE -ne 0) { throw 'npm version failed.' }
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
        git commit -m "chore(release): set package version to $Version" -- @paths
        if ($LASTEXITCODE -ne 0) { throw 'Version commit failed.' }
    }
}
finally { Pop-Location }
