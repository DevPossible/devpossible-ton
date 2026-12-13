#Requires -Version 7.0
<#
.SYNOPSIS
    Check or set only the local devpossible-ton package version in the Rust manifests.
.DESCRIPTION
    Run from the repository root or an isolated version-check directory. Validate
    every record before writing. No Cargo invocation or dependency resolution.
#>
[CmdletBinding()]
param(
    [Parameter(Mandatory)][string]$Version,
    [switch]$Check
)

$ErrorActionPreference = 'Stop'
$number = '(?:0|[1-9][0-9]*)'
$release = "\A$number\.$number\.$number(?:-(?:alpha|beta|rc)(?:\.[1-9][0-9]*)?)?\z"
if ($Version -cnotmatch $release) { throw "Invalid Rust release version '$Version'." }

# Restrict matching to the package table. Dependencies may have their own
# version fields, and Cargo.lock also has a top-level format version.
$updates = @{}
foreach ($path in 'src/Rust/Cargo.toml', 'src/Rust/Cargo.lock', 'tests/e2e/rust/Cargo.lock') {
    $text = Get-Content -LiteralPath $path -Raw -Encoding utf8
    $header = if ($path.EndsWith('.toml')) { '\[package\]' } else { '\[\[package\]\]' }
    $tables = [regex]::Matches($text, "(?ms)^[ \t]*$header[ \t]*(?:#[^\r\n]*)?\r?\n.*?(?=^[ \t]*\[|\z)")
    $records = @($tables | Where-Object {
        $_.Value -cmatch '(?m)^[ \t]*name[ \t]*=[ \t]*"devpossible-ton"[ \t]*(?:#.*)?\r?$'
    })
    if ($records.Count -ne 1) { throw "Expected one devpossible-ton package in $path." }
    $record = $records[0]
    if ([regex]::Matches($record.Value, '(?m)^[ \t]*name[ \t]*=').Count -ne 1 -or
        $record.Value -cmatch '(?m)^[ \t]*(?:source|checksum)[ \t]*=') {
        throw "Expected a local devpossible-ton package in $path."
    }
    $fields = [regex]::Matches($record.Value, '(?m)^[ \t]*version[ \t]*=[ \t]*"([^"\r\n]+)"[ \t]*(?:#.*)?\r?$')
    if ($fields.Count -ne 1 -or $fields[0].Groups[1].Value -cnotmatch $release -or
        [regex]::Matches($record.Value, '(?m)^[ \t]*version[ \t]*=').Count -ne 1) {
        throw "Expected one package version in $path."
    }
    $current = $fields[0].Groups[1]
    if ($current.Value -ceq $Version) { continue }
    if ($Check) { throw "Version mismatch in $path. Expected $Version, found '$($current.Value)'." }

    $offset = $record.Index + $current.Index
    $updates[$path] = $text.Remove($offset, $current.Length).Insert($offset, $Version)
}

foreach ($path in $updates.Keys) {
    Set-Content -LiteralPath $path -Value $updates[$path] -Encoding utf8NoBOM -NoNewline
}
