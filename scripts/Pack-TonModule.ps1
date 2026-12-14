#Requires -Version 7.2
<#
.SYNOPSIS
    Package the PowerShell module using the release DLL already inside the .NET package.
#>
[CmdletBinding()]
param([Parameter(Mandatory)][string]$Directory)

$ErrorActionPreference = 'Stop'
$root = Split-Path $PSScriptRoot
$versions = & "$root/update-version.ps1" -Check
$version = $versions.Version
$galleryVersion = $versions.GalleryVersion
$core, $label = $galleryVersion -split '-', 2
$pre = if ($label) { "Prerelease = '$label'" } else { '' }
$source = Join-Path $root 'src/PowerShell/DevPossible.Ton'
$directory = (Resolve-Path -LiteralPath $Directory).ProviderPath
$nuget = Join-Path $directory "DevPossible.Ton.$version.nupkg"
$output = Join-Path $directory 'powershell'
$work = Join-Path $directory ".module-$([guid]::NewGuid())"
$module = Join-Path $work 'DevPossible.Ton'
$lib = New-Item -ItemType Directory -Path (Join-Path $module 'lib') -Force
try {
    $zip = [IO.Compression.ZipFile]::OpenRead($nuget)
    try {
        $entry = $zip.GetEntry('lib/netstandard2.1/DevPossible.Ton.dll')
        if (!$entry) { throw 'The .NET package lacks the expected TON assembly.' }
        [IO.Compression.ZipFileExtensions]::ExtractToFile($entry, (Join-Path $lib.FullName 'DevPossible.Ton.dll'))
    } finally { $zip.Dispose() }

    foreach ($file in 'DevPossible.Ton.psm1', 'README.md') {
        Copy-Item -LiteralPath (Join-Path $source $file) -Destination $module
    }
    Copy-Item -LiteralPath "$root/LICENSE" -Destination $module
    $template = Get-Content -LiteralPath "$source/DevPossible.Ton.psd1.in" -Raw
    $template.Replace('__VERSION__', $core).Replace('__PRERELEASE__', $pre) |
        Set-Content -LiteralPath "$module/DevPossible.Ton.psd1" -Encoding utf8NoBOM
    New-Item -ItemType Directory -Path $output | Out-Null
    Compress-PSResource -Path $module -DestinationPath $output
    $name = "DevPossible.Ton.$galleryVersion.nupkg"
    if (!(Test-Path -LiteralPath (Join-Path $output $name) -PathType Leaf)) {
        throw "Expected Gallery package $name."
    }
    Write-Host "Packed powershell/$name"
} finally {
    # Only remove the unique staging directory created under the selected output.
    if ([IO.Path]::GetDirectoryName([IO.Path]::GetFullPath($work)) -eq [IO.Path]::TrimEndingDirectorySeparator($directory)) {
        Remove-Item -LiteralPath $work -Recurse -Force
    }
}
