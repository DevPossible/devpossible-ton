#Requires -Version 7.2
using namespace DevPossible.Ton
using namespace System.Collections
using namespace System.Collections.Generic
using namespace System.IO

Set-StrictMode -Version 3.0
$ErrorActionPreference = 'Stop'

function Resolve-TonFilePath {
    param([string]$LiteralPath)

    # Honor the caller's PowerShell location and drives without expanding wildcards.
    $provider = $drive = $null
    $path = $ExecutionContext.SessionState.Path.GetUnresolvedProviderPathFromPSPath(
        $LiteralPath, [ref]$provider, [ref]$drive)
    if ($provider.Name -ne 'FileSystem') { throw 'TON files require a file system path.' }
    return $path
}

function Get-TonParseOptions {
    param([switch]$Strict)

    $options = [TonParseOptions]::new()
    $options.StrictMode = $Strict.IsPresent
    $options.LoadExternalSchemas = $false
    return $options
}

function ConvertTo-TonValue {
    param([AllowNull()][object]$Value, [int]$Depth = 0)

    if ($null -eq $Value) { return [TonValue]::From($null) }
    if ($Value -is [TonValue]) { return $Value }

    # Map collections directly. The .NET reflection fallback cannot see
    # PowerShell note properties, and array enumeration can lose empty lists.
    $dictionary = $Value -is [IDictionary]
    $record = $Value.GetType() -eq [System.Management.Automation.PSCustomObject]
    if ($dictionary -or $record -or $Value -is [IList]) {
        if ($Depth -ge 100) { throw 'Circular reference or TON nesting beyond 100 levels.' }
        if ($dictionary -or $record) {
            $obj = [TonObject]::new()
            if ($dictionary) {
                foreach ($entry in $Value.GetEnumerator()) {
                    $child = ConvertTo-TonValue -Value $entry.Value -Depth ($Depth + 1)
                    $obj.Properties.Add([string]$entry.Key, $child)
                }
            } else {
                foreach ($property in $Value.PSObject.Properties) {
                    $child = ConvertTo-TonValue -Value $property.Value -Depth ($Depth + 1)
                    $obj.Properties.Add($property.Name, $child)
                }
            }
            return [TonValue]::From($obj)
        }

        $items = [List[TonValue]]::new()
        foreach ($item in $Value) {
            $items.Add((ConvertTo-TonValue -Value $item -Depth ($Depth + 1)))
        }
        return [TonValue]::From($items)
    }

    if ($Value -is [byte] -or $Value -is [sbyte] -or $Value -is [int16] -or
        $Value -is [uint16] -or $Value -is [uint32] -or $Value -is [uint64]) {
        $Value = [long]$Value
    }
    if (($Value -is [double] -or $Value -is [single]) -and ![double]::IsFinite($Value)) {
        throw 'TON numbers must be finite.'
    }
    return [TonValue]::From($Value)
}

function ConvertFrom-Ton {
    <#
    .SYNOPSIS
    Parse one TON object per input string and return an editable TonDocument.
    .PARAMETER Strict
    Reject duplicate keys, including those in nested objects.
    .EXAMPLE
    $doc = '{ id = "tie" }' | ConvertFrom-Ton -Strict
    #>
    [CmdletBinding()]
    [OutputType([DevPossible.Ton.TonDocument])]
    param(
        [Parameter(Mandatory, Position = 0, ValueFromPipeline)]
        [string]$InputObject,
        [switch]$Strict
    )
    begin {
        $parser = [TonParser]::new()
        $options = Get-TonParseOptions -Strict:$Strict
    }
    process {
        $parser.Parse($InputObject, $options)
    }
}

function Import-Ton {
    <#
    .SYNOPSIS
    Read a literal file path and return an editable TonDocument.
    .PARAMETER Strict
    Reject duplicate keys while parsing.
    .EXAMPLE
    Import-Ton -LiteralPath './settings[1].ton' -Strict
    #>
    [CmdletBinding()]
    [OutputType([DevPossible.Ton.TonDocument])]
    param(
        [Parameter(Mandatory, Position = 0, ValueFromPipeline)]
        [Alias('Path')]
        [string]$LiteralPath,
        [switch]$Strict
    )
    begin {
        $parser = [TonParser]::new()
        $options = Get-TonParseOptions -Strict:$Strict
    }
    process {
        $path = Resolve-TonFilePath -LiteralPath $LiteralPath
        $parser.ParseFile($path, $options)
    }
}

function ConvertTo-Ton {
    <#
    .SYNOPSIS
    Serialize a TonDocument, dictionary or custom object to TON text.
    .DESCRIPTION
    Arrays are supported inside objects. Serializing a parsed document retains
    its embedded schemas and collects its comments above the data.
    .PARAMETER Compress
    Omit indentation and optional line breaks.
    .EXAMPLE
    [ordered]@{ id = 'tie'; scores = @(1, 2) } | ConvertTo-Ton -Compress
    #>
    [CmdletBinding()]
    [OutputType([string])]
    param(
        [Parameter(Mandatory, Position = 0, ValueFromPipeline)]
        [object]$InputObject,
        [switch]$Compress
    )
    process {
        if ($InputObject -is [TonDocument]) {
            $document = $InputObject
        } else {
            $root = ConvertTo-TonValue -Value $InputObject
            if ($root.Value -isnot [TonObject]) {
                throw 'Expected a TonDocument, dictionary or custom object at the root.'
            }
            $document = [TonDocument]::new($root.Value)
        }

        # The compact preset also suppresses data. Only change layout here.
        $options = if ($Compress) { [TonSerializeOptions]::Compact } else { [TonSerializeOptions]::Default }
        $options.IncludeSchema = $true
        $options.OmitUndefinedValues = $false
        $options.OmitNullValues = $false
        $options.OmitEmptyCollections = $false
        if ($null -ne $document.Header) {
            $options.IncludeHeader = $true
            $options.TonVersion = $document.Header.TonVersion
        }
        [TonSerializer]::new().SerializeDocument($document, $options)
    }
}

function Export-Ton {
    <#
    .SYNOPSIS
    Write one TON object to a literal path as UTF-8 without a byte order mark.
    .PARAMETER Force
    Allow replacement of an existing file.
    .PARAMETER Compress
    Omit indentation and optional line breaks.
    .EXAMPLE
    @{ name = 'demo' } | Export-Ton './settings.ton' -WhatIf
    #>
    [CmdletBinding(SupportsShouldProcess)]
    param(
        [Parameter(Mandatory, Position = 0)]
        [Alias('Path')]
        [string]$LiteralPath,
        [Parameter(Mandatory, Position = 1, ValueFromPipeline)]
        [object]$InputObject,
        [switch]$Compress,
        [switch]$Force
    )
    begin { $text = $null }
    process {
        # Defer opening the file until the pipeline delivers exactly one value.
        if ($null -ne $text) { throw 'Export-Ton accepts only one object per file.' }
        $text = ConvertTo-Ton -InputObject $InputObject -Compress:$Compress
    }
    end {
        if ($null -eq $text) { return }
        $path = Resolve-TonFilePath -LiteralPath $LiteralPath
        if (!$PSCmdlet.ShouldProcess($path, 'Write TON document')) { return }
        if (!$Force -and [File]::Exists($path)) {
            throw 'The destination already exists. Use -Force to replace it.'
        }
        $bytes = [Text.UTF8Encoding]::new($false, $true).GetBytes($text)
        $mode = if ($Force) { [FileMode]::Create } else { [FileMode]::CreateNew }
        $stream = [File]::Open($path, $mode, [FileAccess]::Write, [FileShare]::None)
        try { $stream.Write($bytes, 0, $bytes.Length) }
        finally { $stream.Dispose() }
    }
}

function Format-Ton {
    <#
    .SYNOPSIS
    Parse and format TON text while retaining comments and embedded schemas.
    .PARAMETER Compress
    Omit indentation and optional line breaks.
    .EXAMPLE
    '{id="tie"}' | Format-Ton
    #>
    [CmdletBinding()]
    [OutputType([string])]
    param(
        [Parameter(Mandatory, Position = 0, ValueFromPipeline)]
        [string]$InputObject,
        [switch]$Compress
    )
    process {
        $document = ConvertFrom-Ton -InputObject $InputObject
        ConvertTo-Ton -InputObject $document -Compress:$Compress
    }
}

function Test-Ton {
    <#
    .SYNOPSIS
    Check TON syntax and embedded schema rules.
    .DESCRIPTION
    Returns false for malformed or invalid input. File access errors terminate.
    Native validation can apply schema defaults to a supplied document.
    .PARAMETER Strict
    Reject duplicate keys when parsing text or files. Existing documents
    have already been parsed.
    .EXAMPLE
    Test-Ton -LiteralPath './settings.ton' -Strict
    #>
    [CmdletBinding(DefaultParameterSetName = 'Input')]
    [OutputType([bool])]
    param(
        [Parameter(Mandatory, Position = 0, ValueFromPipeline, ParameterSetName = 'Input')]
        [AllowEmptyString()]
        [object]$InputObject,
        [Parameter(Mandatory, ParameterSetName = 'File')]
        [Alias('Path')]
        [string]$LiteralPath,
        [switch]$Strict
    )
    process {
        if ($PSCmdlet.ParameterSetName -eq 'File') {
            $path = Resolve-TonFilePath -LiteralPath $LiteralPath
            $value = [File]::ReadAllText($path)
        } else {
            $value = $InputObject
        }
        try {
            if ($value -is [TonDocument]) {
                $document = $value
            } elseif ($value -is [string]) {
                $document = ConvertFrom-Ton -InputObject $value -Strict:$Strict
            } else {
                return $false
            }
            $document.Validate().IsValid
        } catch {
            $false
        }
    }
}

Export-ModuleMember -Function ConvertFrom-Ton, Import-Ton, ConvertTo-Ton, Export-Ton, Format-Ton, Test-Ton
