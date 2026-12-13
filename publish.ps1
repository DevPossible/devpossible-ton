#Requires -Version 7.0
<#
.SYNOPSIS
    Publish verified TON artifacts for the current commit.
.DESCRIPTION
    Runs pack.ps1 unless -SkipBuild selects its completed output. -DryRun
    checks files and hashes without credentials, registry requests or uploads.
    -TestRepository selects test NuGet and PyPI endpoints. npm needs an explicit
    non-production -Registry in test mode. -Force bypasses the prompt only.
#>
[CmdletBinding()]
param(
    [ValidateSet('CSharp', 'JavaScript', 'Python', 'All')]
    [string]$Language = 'All',
    [string]$NuGetApiKey = $env:NUGET_API_KEY,
    [string]$NpmToken = $env:NPM_TOKEN,
    [string]$PyPiToken = $env:PYPI_TOKEN,
    [uri]$Source = 'https://api.nuget.org/v3/index.json',
    [uri]$Registry = 'https://registry.npmjs.org/',
    [uri]$PyPiRepository = 'https://upload.pypi.org/legacy/',
    [switch]$TestRepository,
    [switch]$DryRun,
    [switch]$SkipBuild,
    [switch]$Force
)
$ErrorActionPreference = 'Stop'

function Get-TonArtifact([string]$Name) {
    $path = Join-Path $dist $Name
    $digest = (Get-FileHash -Algorithm SHA256 -LiteralPath $path).Hash.ToLowerInvariant()
    if ($checksums -cnotcontains "$digest  $Name") {
        throw "Missing or incorrect SHA256SUMS entry for $Name."
    }
    Write-Host "Verified $Name"
    return $path
}

Push-Location -LiteralPath $PSScriptRoot
try {
    $nuget = $Language -in 'CSharp', 'All'
    $npm = $Language -in 'JavaScript', 'All'
    $pypi = $Language -in 'Python', 'All'
    if ($TestRepository) {
        $Source = 'https://int.nugettest.org/v3/index.json'
        $PyPiRepository = 'https://test.pypi.org/legacy/'
        if ($npm -and (-not $PSBoundParameters.ContainsKey('Registry') -or
            $Registry.Host.TrimEnd('.') -in 'registry.npmjs.org', 'registry.npmjs.com')) {
            throw 'Test mode requires an explicit non-production npm registry.'
        }
    }
    foreach ($endpoint in $Source, $Registry, $PyPiRepository) {
        if ($endpoint.Scheme -ne 'https' -or $endpoint.UserInfo -or $endpoint.Query -or $endpoint.Fragment) {
            throw 'Use an HTTPS registry URL without credentials, query or fragment.'
        }
    }
    if (-not $DryRun) {
        if ($nuget -and -not $NuGetApiKey) { throw 'Set NUGET_API_KEY.' }
        if ($npm -and -not $NpmToken) { throw 'Set NPM_TOKEN.' }
        if ($pypi -and -not $PyPiToken) { throw 'Set PYPI_TOKEN.' }
    }

    $versions = & ./update-version.ps1 -Check
    if (!$TestRepository -and !$DryRun) {
        $versions = & ./scripts/Test-ReleaseTag.ps1 -Tag "v$($versions.Version)"
    }
    $head = git rev-parse --verify HEAD
    if ($LASTEXITCODE -ne 0) { throw 'Cannot identify the current commit.' }
    $changes = git status --porcelain
    if ($LASTEXITCODE -ne 0 -or $changes) { throw 'Publishing requires a clean checkout.' }
    if (-not $SkipBuild) {
        & ./pack.ps1
        if ($LASTEXITCODE -ne 0) { throw 'Packaging failed.' }
    }
    $dist = Join-Path $PSScriptRoot ".dist/$head"
    $checksums = Get-Content -LiteralPath (Join-Path $dist 'SHA256SUMS')
    if ($nuget) {
        $nupkg = Get-TonArtifact "DevPossible.Ton.$($versions.Version).nupkg"
        Write-Host "NuGet target $Source"
    }
    if ($npm) {
        $tarball = Get-TonArtifact "devpossible-ton-$($versions.Version).tgz"
        Write-Host "npm target $Registry"
    }
    if ($pypi) {
        $wheel = Get-TonArtifact "devpossible_ton-$($versions.PythonVersion)-py3-none-any.whl"
        $sdist = Get-TonArtifact "devpossible_ton-$($versions.PythonVersion).tar.gz"
        Write-Host "PyPI target $PyPiRepository"
    }
    if ($DryRun) {
        Write-Host 'Dry run complete. No packages uploaded.'
        return
    }

    # Preflight every requested client before the first upload.
    if ($nuget) { Get-Command dotnet | Out-Null }
    if ($npm) { Get-Command npm | Out-Null }
    if ($pypi) {
        python -m twine check --strict $wheel $sdist
        if ($LASTEXITCODE -ne 0) { throw 'Twine check failed.' }
    }
    if (-not $Force -and (Read-Host "Publish $Language version $($versions.Version)? Type yes") -cne 'yes') {
        throw 'Publish cancelled.'
    }
    if ($nuget) {
        dotnet nuget push $nupkg --api-key $NuGetApiKey --source $Source.AbsoluteUri
        if ($LASTEXITCODE -ne 0) { throw 'NuGet upload failed.' }
    }
    if ($npm) {
        $config = New-TemporaryFile
        $oldToken = $env:NODE_AUTH_TOKEN
        $oldConfig = $env:NPM_CONFIG_USERCONFIG
        try {
            $env:NODE_AUTH_TOKEN = $NpmToken
            $env:NPM_CONFIG_USERCONFIG = $config.FullName
            $scope = $Registry.AbsoluteUri.Substring('https:'.Length).TrimEnd('/')
            # npm expands this placeholder. The token never goes into a file.
            Set-Content -LiteralPath $config.FullName -Value ($scope + '/:_authToken=${NODE_AUTH_TOKEN}') -Encoding utf8NoBOM
            $tag = if ($versions.Version.Contains('-')) { 'next' } else { 'latest' }
            npm publish $tarball --registry $Registry.AbsoluteUri --access public --tag $tag --ignore-scripts
            if ($LASTEXITCODE -ne 0) { throw 'npm upload failed.' }
        }
        finally {
            $env:NODE_AUTH_TOKEN = $oldToken
            $env:NPM_CONFIG_USERCONFIG = $oldConfig
            Remove-Item -LiteralPath $config.FullName
        }
    }
    if ($pypi) {
        $oldPassword = $env:TWINE_PASSWORD
        try {
            $env:TWINE_PASSWORD = $PyPiToken
            python -m twine upload --non-interactive --repository-url $PyPiRepository.AbsoluteUri --username __token__ $wheel $sdist
            if ($LASTEXITCODE -ne 0) { throw 'PyPI upload failed.' }
        }
        finally { $env:TWINE_PASSWORD = $oldPassword }
    }
    Write-Host "Published $Language version $($versions.Version) from $head."
}
finally { Pop-Location }
