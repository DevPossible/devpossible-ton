#Requires -Version 7.0
<#
.SYNOPSIS
    Test the local .nupkg, wheel, Go source archive and .crate as external consumers.
.DESCRIPTION
    Checks public entry points without publishing or contacting registries.
    Use with trusted local output from pack.ps1. Rust's third-party dependencies
    must already be available from the locked build.
#>
[CmdletBinding()]
param([Parameter(Mandatory)][string]$Directory)

$ErrorActionPreference = 'Stop'
. "$PSScriptRoot/../initialize.ps1"

# @TestID: INT-PACKAGE-101 F-012-05
function Get-TonArtifact {
    param([string]$Pattern)
    $files = @(Get-ChildItem -LiteralPath $Directory -File -Filter $Pattern)
    if ($files.Count -ne 1) { throw "Expected exactly one $Pattern in $Directory." }
    return $files[0]
}

function Test-TonNuGet {
    param([IO.FileInfo]$Package)
    if ($Package.Name -cnotmatch '^DevPossible\.Ton\.(\d+\.\d+\.\d+(?:-[0-9A-Za-z.-]+)?)\.nupkg$') {
        throw "Unexpected package name $($Package.Name)."
    }
    $version = $Matches[1]
    New-Item -ItemType Directory -Path feed | Out-Null
    Copy-Item -LiteralPath $Package.FullName -Destination feed
    Set-Content -LiteralPath NuGet.Config -Value @'
<configuration>
  <packageSources><clear/><add key="local" value="./feed"/></packageSources>
</configuration>
'@
    Set-Content -LiteralPath Consumer.csproj -Value @"
<Project Sdk="Microsoft.NET.Sdk">
  <PropertyGroup>
    <OutputType>Exe</OutputType>
    <TargetFramework>net8.0</TargetFramework>
    <NuGetAudit>false</NuGetAudit>
  </PropertyGroup>
  <ItemGroup>
    <PackageReference Include="DevPossible.Ton" Version="[$version]" />
  </ItemGroup>
</Project>
"@
    Set-Content -LiteralPath Program.cs -Value @'
using DevPossible.Ton;

var doc = new TonParser().Parse("{(ldl) id='tie'} #! {(ldl) /id=string(required)}", TonParseOptions.Strict);
if (!doc.Validate().IsValid || !Equals(doc.GetValue("/id"), "tie"))
    throw new System.Exception("NuGet consumer failed");
'@
    Invoke-TonCommand dotnet @('restore', 'Consumer.csproj', '--configfile', 'NuGet.Config', '--packages', 'packages')
    Invoke-TonCommand dotnet @('run', '--project', 'Consumer.csproj', '--no-restore', '--configuration', 'Release')
}

function Test-TonWheel {
    param([IO.FileInfo]$Package, [string]$Python)
    Invoke-TonCommand $Python @('-I', '-m', 'pip', '--isolated', 'install', '--no-index',
        '--no-cache-dir', '--no-deps', '--target', 'wheel', $Package.FullName)
    Set-Content -LiteralPath consumer.py -Value @'
from pathlib import Path
import sys

sys.path.insert(0, str(Path("wheel").resolve()))
import devpossible_ton as ton

doc = ton.parse("{(ldl) id='tie'} #! {(ldl) /id=string(required)}", ton.TonParseOptions(strict_mode=True))
if not ton.validate(doc).is_valid or doc.to_json()["id"] != "tie":
    raise RuntimeError("Wheel consumer failed")
'@
    Invoke-TonCommand $Python @('-I', '-S', 'consumer.py')
}

function Test-TonGoSource {
    param([IO.FileInfo]$Package)
    [IO.Compression.ZipFile]::ExtractToDirectory($Package.FullName, (Join-Path $PWD 'module'))
    Set-Content -LiteralPath go.mod -Value @'
module example.org/ton-consumer

go 1.22

require github.com/DevPossible/devpossible-ton/src/Go v0.0.0

replace github.com/DevPossible/devpossible-ton/src/Go => ./module
'@
    Set-Content -LiteralPath main.go -Value @'
package main

import "github.com/DevPossible/devpossible-ton/src/Go"

func main() {
    doc, err := ton.Parse("{(ldl) id='tie'} #! {(ldl) /id=string(required)}", ton.ParseOptions{Strict: true})
    if err != nil || doc.Validate() != nil || doc.Root.Properties["id"] != "tie" {
        panic("Go consumer failed")
    }
}
'@
    $proxy, $workspace, $toolchain = $env:GOPROXY, $env:GOWORK, $env:GOTOOLCHAIN
    try {
        $env:GOPROXY = 'off'
        $env:GOWORK = 'off'
        $env:GOTOOLCHAIN = 'local'
        Invoke-TonCommand go @('run', '-mod=readonly', '.')
    } finally {
        $env:GOPROXY, $env:GOWORK, $env:GOTOOLCHAIN = $proxy, $workspace, $toolchain
    }
}

function Test-TonCrate {
    param([IO.FileInfo]$Package, [string]$Python)
    Set-Content -LiteralPath unpack.py -Value @'
from pathlib import Path
import sys
import tarfile

path = Path(sys.argv[1])
with tarfile.open(path, "r:gz") as archive:
    for member in archive:
        parts = Path(member.name).parts
        if not (member.isfile() or member.isdir()) or not parts or parts[0] != path.stem or ".." in parts:
            raise ValueError("Invalid crate member")
    archive.extractall(filter="data")
Path(path.stem).rename("crate")
'@
    Invoke-TonCommand $Python @('-I', '-S', 'unpack.py', $Package.FullName)
    Set-Content -LiteralPath Cargo.toml -Value @'
[package]
name = "ton-consumer"
version = "0.0.0"
edition = "2024"

[dependencies]
devpossible-ton = { path = "crate" }

[[bin]]
name = "consumer"
path = "main.rs"
'@
    Set-Content -LiteralPath main.rs -Value @'
fn main() {
    let doc = devpossible_ton::parse_strict("{(ldl) id='tie'} #! {(ldl) /id=string(required)}").unwrap();
    assert!(doc.validate().is_empty());
    assert_eq!(doc.to_json()["id"], "tie");
}
'@
    Copy-Item -LiteralPath 'crate/Cargo.lock' -Destination Cargo.lock
    Invoke-TonCommand cargo @('run', '--offline', '--quiet', '--target-dir', 'target')
}

$Directory = (Resolve-Path -LiteralPath $Directory).ProviderPath
$python = Get-TonPythonPath
$parent = [IO.Path]::GetFullPath([IO.Path]::GetTempPath())
$work = Join-Path $parent "ton-consumer-$([guid]::NewGuid())"
New-Item -ItemType Directory -Path $work | Out-Null
Push-Location -LiteralPath $work
try {
    Test-TonNuGet (Get-TonArtifact 'DevPossible.Ton.*.nupkg')
    Test-TonWheel (Get-TonArtifact 'devpossible_ton-*.whl') $python
    Test-TonGoSource (Get-TonArtifact 'go-source.zip')
    Test-TonCrate (Get-TonArtifact 'devpossible-ton-*.crate') $python
    Write-Output 'Verified NuGet, Python wheel, Go archive and Rust crate consumer imports.'
} finally {
    Pop-Location
    $resolved = (Resolve-Path -LiteralPath $work).ProviderPath
    if ($resolved -ne $work -or [IO.Path]::GetRelativePath($parent, $resolved) -notmatch '^ton-consumer-[0-9a-f-]{36}$') {
        throw "Unexpected consumer workspace path $resolved."
    }
    Remove-Item -LiteralPath $resolved -Recurse -Force
}
