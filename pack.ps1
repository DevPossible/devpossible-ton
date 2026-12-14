#Requires -Version 7.2
<#
.SYNOPSIS
    Build, lint, test and collect local packages. No package is uploaded.
.DESCRIPTION
    Clean checkout outputs use .dist/<commit>/ and are reused only after verification.
    -AllowDirty enables local smoke tests in .dist/local-<unique-id>/ for uncommitted code.
    Go is released through a Git tag. Its zip here is a source snapshot for inspection.
#>
[CmdletBinding()]
param([switch]$AllowDirty)

$ErrorActionPreference = 'Stop'
. "$PSScriptRoot/initialize.ps1"

if (!(Get-Command Microsoft.PowerShell.PSResourceGet\Compress-PSResource -ErrorAction SilentlyContinue)) {
    throw 'Packaging requires Microsoft.PowerShell.PSResourceGet with Compress-PSResource. See CI-CD.md.'
}

function Get-TonChecksum {
    param([string]$Directory, [string[]]$Files)
    foreach ($file in $Files) {
        $path = Join-Path $Directory $file
        $hash = (Get-FileHash -Algorithm SHA256 -LiteralPath $path).Hash.ToLowerInvariant()
        "$hash  $file"
    }
}

Push-Location -LiteralPath $PSScriptRoot
try {
    $head = Invoke-TonCommand git @('rev-parse', '--verify', 'HEAD')
    $dirty = Invoke-TonCommand git @('status', '--porcelain')
    if ($dirty -and !$AllowDirty) { throw 'Use a clean checkout, or -AllowDirty for local verification only.' }
    $identity = if ($dirty) { "local-$([guid]::NewGuid())" } else { $head }
    $output = Join-Path $PSScriptRoot ".dist/$identity"
    $versions = & ./update-version.ps1 -Check
    $nuget = "DevPossible.Ton.$($versions.Version).nupkg"
    $tarball = "devpossible-ton-$($versions.Version).tgz"
    $wheel = "devpossible_ton-$($versions.PythonVersion)-py3-none-any.whl"
    $sdist = "devpossible_ton-$($versions.PythonVersion).tar.gz"
    $files = @($nuget, $tarball, $wheel, $sdist, "powershell/DevPossible.Ton.$($versions.GalleryVersion).nupkg")
    $languages = Get-TonLanguage All
    if ('Go' -in $languages) { $files += 'go-source.zip' }
    if ('Rust' -in $languages) {
        $metadata = Invoke-TonCommand cargo @('metadata', '--manifest-path', 'src/Rust/Cargo.toml',
            '--locked', '--format-version', '1', '--no-deps') | ConvertFrom-Json
        $crate = "$($metadata.packages[0].name)-$($metadata.packages[0].version).crate"
        $files += $crate
    }

    if (Test-Path -LiteralPath $output) {
        $actual = Get-TonChecksum $output $files
        $expected = Get-Content -LiteralPath (Join-Path $output 'SHA256SUMS')
        if (Compare-Object $expected $actual -CaseSensitive) { throw "Checksums do not match in $output." }
        Write-Output "Verified existing packages in $output"
        return
    }

    Invoke-TonCommand pwsh @('-NoProfile', '-NonInteractive', '-File', 'build.ps1', '-Clean', '-Lint')
    Invoke-TonCommand pwsh @('-NoProfile', '-NonInteractive', '-File', 'test.ps1')

    $stage = (New-Item -ItemType Directory -Path ".dist/.pack-$([guid]::NewGuid())" -Force).FullName
    Copy-Item -LiteralPath "src/CSharp/DevPossible.Ton/bin/Release/$nuget" -Destination $stage
    & ./scripts/Pack-TonModule.ps1 -Directory $stage
    foreach ($package in $wheel, $sdist) {
        Copy-Item -LiteralPath "src/Python/devpossible_ton/dist/$package" -Destination $stage
    }
    Push-Location -LiteralPath 'src/JavaScript/devpossible-ton'
    try {
        Invoke-TonCommand npm @('pack', '--ignore-scripts', '--pack-destination', $stage)
    } finally {
        Pop-Location
    }

    if ('Go' -in $languages) {
        $archive = Join-Path $stage 'go-source.zip'
        if ($dirty) {
            $sources = Invoke-TonCommand git @('ls-files', '--cached', '--others', '--exclude-standard', '--', 'src/Go')
            $zip = [IO.Compression.ZipFile]::Open($archive, 'Create')
            try {
                foreach ($file in $sources) {
                    if ($file -notmatch '^src/Go/(.+)$') { throw "Unexpected Go path $file" }
                    $path = Join-Path $PSScriptRoot $file
                    [IO.Compression.ZipFileExtensions]::CreateEntryFromFile($zip, $path, $Matches[1]) | Out-Null
                }
            } finally {
                $zip.Dispose()
            }
        } else {
            Invoke-TonCommand git @('archive', '--format=zip', "--output=$archive", "${head}:src/Go")
        }
    }
    if ('Rust' -in $languages) {
        $flags = @('package', '--manifest-path', 'src/Rust/Cargo.toml', '--locked')
        if ($dirty) { $flags += '--allow-dirty' }
        Invoke-TonCommand cargo $flags
        Copy-Item -LiteralPath (Join-Path $metadata.target_directory "package/$crate") -Destination $stage
    }

    Invoke-TonCommand pwsh @('-NoProfile', '-NonInteractive', '-File', 'scripts/Test-NativePackages.ps1',
        '-Directory', $stage)
    if (!$dirty -and ((Invoke-TonCommand git @('status', '--porcelain')) -or
        (Invoke-TonCommand git @('rev-parse', '--verify', 'HEAD')) -cne $head)) {
        throw 'Source changed during packaging. The artifact set is incomplete.'
    }
    $checksums = Get-TonChecksum $stage $files
    Set-Content -LiteralPath (Join-Path $stage 'SHA256SUMS') -Value $checksums -Encoding utf8NoBOM
    [IO.Directory]::Move($stage, $output)
    Write-Output "Verified $($files.Count) local packages in $output"
} finally {
    Pop-Location
}
