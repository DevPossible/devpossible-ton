#Requires -Version 7.2
# TON-9. Exercise the packaged module through its public commands.
Describe 'DevPossible.Ton PowerShell module' {
    BeforeAll {
        $module = Import-Module -Name $env:TON_MODULE_MANIFEST -Force -PassThru -ErrorAction Stop
    }

    AfterAll {
        if ($module) { Remove-Module -ModuleInfo $module -Force }
    }

    # @TestID: INT-PACKAGE-101 @F-012-05
    It 'loads all six commands and the document type from the installed module' {
        $module.Name | Should -BeExactly 'DevPossible.Ton'
        foreach ($command in 'ConvertFrom-Ton', 'ConvertTo-Ton', 'Import-Ton', 'Export-Ton', 'Format-Ton', 'Test-Ton') {
            $module.ExportedCommands.ContainsKey($command) | Should -BeTrue
        }
        $document = ConvertFrom-Ton -InputObject '{id = "tie"}'
        $document.GetType().FullName | Should -BeExactly 'DevPossible.Ton.TonDocument'
        $document.GetValue('/id') | Should -BeExactly 'tie'
    }

    # @TestID: PRS-SYNTAX-101 @F-012-01
    It 'exchanges both TON and JSON using equals assignments' {
        $outputs = @('{ id = "tie" }', '{ "id": "tie" }' | ConvertFrom-Ton | ConvertTo-Ton)
        $outputs.Count | Should -Be 2
        foreach ($text in $outputs) {
            $text | Should -Match '\bid\s*='
            (ConvertFrom-Ton $text).GetValue('/id') | Should -BeExactly 'tie'
        }
    }

    # @TestID: EDG-EDGE-001 @F-002-11
    It 'retains the last duplicate property in normal mode' {
        $doc = ConvertFrom-Ton '{name = "first", name = "second"}'
        $doc.GetValue('/name') | Should -BeExactly 'second'
    }

    # @TestID: PRS-DUP-101 @F-012-02
    # @TestID: EDG-ERROR-008 @F-002-12
    It 'rejects duplicates in strict mode only within the same object' {
        foreach ($text in '{id = 1, id = 2}', '{items = [{id = 1, "id" = 2}]}') {
            { $text | ConvertFrom-Ton -Strict } | Should -Throw '*duplicate property*'
            $text | Test-Ton -Strict | Should -BeFalse
        }
        '{items = [{id = 1}, {id = 2}]}' | Test-Ton -Strict | Should -BeTrue
    }

    # @TestID: SER-COMMENT-101 @F-012-03
    It 'retains every comment once and in order through a document edit' {
        $source = @'
// rationale
{ id = "old", /* note */ url = "https://x/#! /* string */" } // end
'@
        $doc = $source | ConvertFrom-Ton
        $doc.SetValue('/id', 'edited')
        $text = $doc | ConvertTo-Ton -Compress
        $previous = -1
        foreach ($comment in '// rationale', '/* note */', '// end') {
            $text.IndexOf($comment) | Should -BeGreaterThan $previous
            $text.LastIndexOf($comment) | Should -Be $text.IndexOf($comment)
            $previous = $text.IndexOf($comment)
        }
        $copy = $text | ConvertFrom-Ton
        $copy.GetValue('/id') | Should -BeExactly 'edited'
        $copy.GetValue('/url') | Should -BeExactly 'https://x/#! /* string */'
    }

    # @TestID: VAL-SCHEMA-101 @F-012-04
    It 'validates and preserves <layout> embedded schemas' -ForEach @(
        @{ Layout = 'single-line'; Schema = '#! {(ldl) /id = string(required) }' }
        @{ Layout = 'multiline'; Schema = @'
#! {(ldl)
 /id = string(required)
}
'@ }
    ) {
        $source = '{(ldl) id = 1}' + [Environment]::NewLine + $Schema
        $source | Test-Ton | Should -BeFalse
        $doc = ConvertFrom-Ton $source
        $doc.GetValue('/id') | Should -Be 1
        $doc | Test-Ton | Should -BeFalse
        $serialized = $doc | ConvertTo-Ton
        $serialized | Should -Match '#!'
        $serialized | Test-Ton | Should -BeFalse
        $doc.SetValue('/id', 'tie')
        $doc | Test-Ton | Should -BeTrue
        $doc | ConvertTo-Ton | Test-Ton | Should -BeTrue
    }

    # @TestID: PRS-ERROR-101 @F-012-06
    It 'reports malformed schemas and trailing input without hiding the parse error' {
        foreach ($source in '{} unexpected', '{} {}', '{} #!', '{} #! {(ldl) /id = string(1)}', '{} #! enum(State) [1]') {
            { ConvertFrom-Ton $source } | Should -Throw
            Test-Ton -InputObject $source | Should -BeFalse
        }
        $outcomes = @('{}', '{', '{id = 2}' | Test-Ton)
        $outcomes.Count | Should -Be 3
        $outcomes[0] | Should -BeTrue
        $outcomes[1] | Should -BeFalse
        $outcomes[2] | Should -BeTrue
    }

    # @TestID: PRS-KEY-101 @F-012-07
    It 'preserves literal keys and checks required properties against actual fields' {
        $text = '{"__proto__": 7, "id:name": 8, "001": 9, "@id": 10, "id": 11, "ID": 12}'
        $doc = $text | ConvertFrom-Ton -Strict | ConvertTo-Ton | ConvertFrom-Ton -Strict
        $doc.RootObject.Properties.Count | Should -Be 6
        $doc.GetValue('/__proto__') | Should -Be 7
        $doc.GetValue('/id:name') | Should -Be 8
        $doc.GetValue('/001') | Should -Be 9
        $doc.GetValue('/@id') | Should -Be 10
        $doc.GetValue('/id') | Should -Be 11
        $doc.GetValue('/ID') | Should -Be 12
        '{(ldl)} #! {(ldl) /constructor = string(required)}' | Test-Ton | Should -BeFalse
    }

    # @TestID: INT-MAPPING-002 @F-004-20
    It 'converts nested ordered maps, hashtables and custom objects without dropping empty values' {
        $value = [ordered]@{
            person = [pscustomobject]@{ name = 'Zoë'; address = @{ city = '東京' } }
            flags = @($true, $false)
            matrix = @(@(1, 2), @(3, 4))
            missing = $null
            empty = @()
        }
        $text = ConvertTo-Ton -InputObject $value -Compress
        $text.Trim() | Should -Not -Match '[\r\n]'
        $doc = ConvertFrom-Ton $text
        $doc.GetValue('/person/name') | Should -BeExactly 'Zoë'
        $doc.GetValue('/person/address/city') | Should -BeExactly '東京'
        $doc.RootObject['flags'].GetArrayElement(0).Value | Should -BeTrue
        $doc.RootObject['flags'].GetArrayElement(1).Value | Should -BeFalse
        $doc.RootObject['matrix'].GetArrayElement(1).GetArrayElement(0).Value | Should -Be 3
        $doc.RootObject.Properties.ContainsKey('missing') | Should -BeTrue
        $null -eq $doc.GetValue('/missing') | Should -BeTrue
        $doc.RootObject['empty'].Type.ToString() | Should -BeExactly 'Array'
        $doc.RootObject['empty'].GetArrayCount() | Should -Be 0
    }

    # @TestID: PRS-BASIC-012 @F-008-14
    # @TestID: SER-BASIC-012 @F-010-14
    It 'keeps undefined distinct from null when compressing a document' {
        $doc = '{pending=undefined, empty=null}' | ConvertFrom-Ton | ConvertTo-Ton -Compress | ConvertFrom-Ton
        $doc.RootObject['pending'].IsUndefined | Should -BeTrue
        $doc.RootObject['empty'].Type.ToString() | Should -BeExactly 'Null'
    }

    # @TestID: EDG-EDGE-014 @F-002-42
    It 'rejects unsupported roots, cycles and nonfinite numbers' {
        { ConvertTo-Ton -InputObject @(1, 2) } | Should -Throw
        { ConvertTo-Ton -InputObject 'text' } | Should -Throw
        { @{ value = [double]::NaN } | ConvertTo-Ton } | Should -Throw
        $cycle = @{}
        $cycle.self = $cycle
        { ConvertTo-Ton -InputObject $cycle } | Should -Throw '*Circular reference*'
    }

    # @TestID: FMT-FORMAT-003 @F-003-03
    It 'preserves comments when formatting and compacts data on request' {
        $source = @'
// Header comment
{ name = 'Test', // Inline comment
  /* Block comment */ value = 42 }
'@
        $formatted = $source | Format-Ton
        $formatted | Should -Match '(?s)// Header comment.*// Inline comment.*/\* Block comment \*/'
        ($formatted | ConvertFrom-Ton).GetValue('/value') | Should -Be 42
        $simple = '{name="Test",nested={value=42}}'
        (Format-Ton -InputObject $simple).Trim() | Should -Match '[\r\n]'
        $compact = $simple | Format-Ton -Compress
        $compact.Trim() | Should -Not -Match '[\r\n]'
        ($compact | ConvertFrom-Ton).GetValue('/nested/value') | Should -Be 42
        { '{' | Format-Ton } | Should -Throw
    }

    # @TestID: INT-BASIC-003 @F-004-04
    # @TestID: INT-BASIC-004 @F-004-05
    It 'uses literal paths and UTF-8 without a BOM for exported documents' {
        $path = Join-Path $TestDrive '[one].ton'
        $copy = Join-Path $TestDrive '[output].ton'
        [IO.File]::WriteAllText($path, '{id = "café ☕"}', [Text.UTF8Encoding]::new($false))
        $doc = $path | Import-Ton
        $doc.GetType().FullName | Should -BeExactly 'DevPossible.Ton.TonDocument'
        $doc.GetValue('/id') | Should -BeExactly 'café ☕'
        $doc | Export-Ton $copy -Compress
        $bytes = [IO.File]::ReadAllBytes($copy)
        [BitConverter]::ToString($bytes, 0, 3) | Should -Not -Be 'EF-BB-BF'
        $text = [Text.UTF8Encoding]::new($false, $true).GetString($bytes)
        $text.Trim() | Should -Not -Match '[\r\n]'
        Test-Ton -Path $copy | Should -BeTrue
        (Import-Ton -LiteralPath $copy).GetValue('/id') | Should -BeExactly 'café ☕'
    }

    # @TestID: INT-BASIC-005 @F-004-06
    It 'updates a file only with Force and preserves comments and schema through the edit' {
        $file = Join-Path $TestDrive 'edit.ton'
        $source = @'
// keep
{(ldl) id = "old"}
#! {(ldl) /id = string(required)}
'@
        [IO.File]::WriteAllText($file, $source)
        $doc = Import-Ton -Path $file
        $doc.SetValue('/id', 42)
        { $doc | Export-Ton -LiteralPath $file } | Should -Throw
        $doc | Export-Ton -Path $file -Force -WhatIf
        [IO.File]::ReadAllText($file) | Should -BeExactly $source
        $doc | Export-Ton -Path $file -Force
        Test-Ton -LiteralPath $file | Should -BeFalse
        [IO.File]::ReadAllText($file) | Should -Match '(?s)// keep.*#!'
        $updated = Import-Ton $file
        $updated.GetValue('/id') | Should -Be 42
        $updated.SetValue('/id', 'new')
        $updated | Export-Ton $file -Force
        Test-Ton -LiteralPath $file | Should -BeTrue
        (Import-Ton $file).GetValue('/id') | Should -BeExactly 'new'
    }

    # @TestID: INT-BASIC-004 @F-004-05
    It 'keeps the target untouched on WhatIf and multiple pipeline inputs' {
        $path = Join-Path $TestDrive 'pipeline.ton'
        Export-Ton -InputObject @{ id = 1 } -LiteralPath $path -WhatIf
        Test-Path -LiteralPath $path | Should -BeFalse
        [pscustomobject]@{ id = 1 } | Export-Ton $path
        $before = [IO.File]::ReadAllText($path)
        { @{ id = 2 }, @{ id = 3 } | Export-Ton $path -Force } | Should -Throw
        [IO.File]::ReadAllText($path) | Should -BeExactly $before
        (Import-Ton $path).GetValue('/id') | Should -Be 1
    }

    # @TestID: EDG-ERROR-029 @F-002-55
    # @TestID: PRS-DUP-101 @F-012-02
    It 'distinguishes invalid file content from file access failures' {
        $path = Join-Path $TestDrive 'bad.ton'
        { Import-Ton -LiteralPath 'Variable:bad' } | Should -Throw '*file system path*'
        { Test-Ton -LiteralPath 'Variable:bad' } | Should -Throw '*file system path*'
        { @{ id = 1 } | Export-Ton 'Variable:bad' -WhatIf } | Should -Throw '*file system path*'
        { Import-Ton $path } | Should -Throw
        { Test-Ton -LiteralPath $path } | Should -Throw
        [IO.File]::WriteAllText($path, '{id=1, id=2}')
        (Import-Ton $path).GetValue('/id') | Should -Be 2
        { Import-Ton $path -Strict } | Should -Throw '*duplicate property*'
        Test-Ton -LiteralPath $path -Strict | Should -BeFalse
        [IO.File]::WriteAllText($path, '{')
        Test-Ton -LiteralPath $path | Should -BeFalse
        { Import-Ton $path } | Should -Throw
    }
}
