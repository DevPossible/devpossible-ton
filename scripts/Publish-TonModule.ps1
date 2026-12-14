#Requires -Version 7.2
<#
.SYNOPSIS
    Publish a verified stable TON module without repackaging it.
.DESCRIPTION
    Use -WhatIf to check a staged package without credentials or registry access.
    Hosted publication requires the approved release tag and PSGALLERY_API_KEY.
#>
[CmdletBinding(SupportsShouldProcess)]
param([Parameter(Mandatory)][string]$Directory)

$ErrorActionPreference = 'Stop'
$root = Split-Path $PSScriptRoot
$versions = & "$root/update-version.ps1" -Check
$relative = "powershell/DevPossible.Ton.$($versions.GalleryVersion).nupkg"
$path = Join-Path (Resolve-Path -LiteralPath $Directory).ProviderPath $relative
$hash = (Get-FileHash -LiteralPath $path -Algorithm SHA256).Hash.ToLowerInvariant()
if ((Get-Content -LiteralPath (Join-Path $Directory 'SHA256SUMS')) -cnotcontains "$hash  $relative") {
    throw 'Gallery package checksum mismatch.'
}
if (!$PSCmdlet.ShouldProcess($relative, 'Publish to PowerShell Gallery')) { return }
if ($versions.Version.Contains('-')) { throw 'The Gallery receives stable versions only.' }
$null = & "$root/scripts/Test-ReleaseTag.ps1" -Tag "v$($versions.Version)"
if (!$env:PSGALLERY_API_KEY) { throw 'Set the PSGALLERY_API_KEY GitHub Actions secret.' }
$repository = Get-PSResourceRepository -Name PSGallery
if ($repository.Uri.AbsoluteUri.TrimEnd('/') -ne 'https://www.powershellgallery.com/api/v2') {
    throw 'Unexpected PSGallery endpoint.'
}
Publish-PSResource -Repository PSGallery -NupkgPath $path -ApiKey $env:PSGALLERY_API_KEY -ErrorAction Stop
