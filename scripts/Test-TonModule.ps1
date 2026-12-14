#Requires -Version 7.2
<#
.SYNOPSIS
    Run Pester in a fresh pwsh process against the extracted Gallery artifact.
#>
[CmdletBinding()]
param([Parameter(Mandatory)][string]$Directory)

$ErrorActionPreference = 'Stop'
$root = Split-Path $PSScriptRoot
$versions = & "$root/update-version.ps1" -Check
$dir = (Resolve-Path -LiteralPath $Directory).ProviderPath
$relative = "powershell/DevPossible.Ton.$($versions.GalleryVersion).nupkg"
$package = Join-Path $dir $relative
$hash = (Get-FileHash -LiteralPath $package -Algorithm SHA256).Hash.ToLowerInvariant()
if ((Get-Content -LiteralPath "$dir/SHA256SUMS") -cnotcontains "$hash  $relative") {
    throw 'Gallery package checksum mismatch.'
}

$work = Join-Path ([IO.Path]::GetTempPath()) "ton-pester-$([guid]::NewGuid())"
$module = Join-Path $work 'DevPossible.Ton'
try {
    [IO.Compression.ZipFile]::ExtractToDirectory($package, $module)
    # @TestID: INT-PACKAGE-101 @F-012-05
    $nuget = [IO.Compression.ZipFile]::OpenRead("$dir/DevPossible.Ton.$($versions.Version).nupkg")
    try {
        $dll = $nuget.GetEntry('lib/netstandard2.1/DevPossible.Ton.dll').Open()
        try { $expected = (Get-FileHash -InputStream $dll -Algorithm SHA256).Hash }
        finally { $dll.Dispose() }
    } finally { $nuget.Dispose() }
    if ((Get-FileHash -LiteralPath "$module/lib/DevPossible.Ton.dll").Hash -cne $expected) {
        throw 'The module does not contain the tested NuGet assembly.'
    }

    pwsh -NoProfile -NonInteractive -File "$PSScriptRoot/Invoke-TonPester.ps1" -ModuleDirectory $module
    if ($LASTEXITCODE) { throw 'The packaged module failed Pester.' }
    Write-Host "Verified $relative SHA256 $hash"
} finally {
    if ((Test-Path -LiteralPath $work) -and
        [IO.Path]::GetDirectoryName([IO.Path]::GetFullPath($work)) -eq [IO.Path]::TrimEndingDirectorySeparator([IO.Path]::GetTempPath())) {
        Remove-Item -LiteralPath $work -Recurse -Force
    }
}
