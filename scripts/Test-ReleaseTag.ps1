#Requires -Version 7.0
<# Compare a release tag, the commit history preceding it and all package manifests. #>
[CmdletBinding()]
param([Parameter(Mandatory)][string]$Tag)

$ErrorActionPreference = 'Stop'
Push-Location -LiteralPath "$PSScriptRoot/.."
try {
    $tags = @(git tag --points-at HEAD --list 'v*')
    if ($LASTEXITCODE -or $Tag -cnotin $tags) { throw "Expected an existing release tag $Tag on HEAD." }
    $release = & ./update-version.ps1 -Check -FromCommits -ExcludeCurrentTag
    if ($Tag -cne "v$($release.Version)") {
        throw "Tag $Tag does not match the calculated release v$($release.Version)."
    }
    return $release
} finally {
    Pop-Location
}
