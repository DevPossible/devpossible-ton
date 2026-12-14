# DevPossible.Ton for PowerShell

Use PowerShell 7.2 or later. The module bundles the TON .NET library, so reading a file needs no SDK, package restore or network access.

## Read and edit

After the first [Gallery release](https://www.powershellgallery.com/packages/DevPossible.Ton) install with `Install-Module DevPossible.Ton -Scope CurrentUser`. Import the module once per session.

```powershell
Import-Module DevPossible.Ton
$doc = Import-Ton -LiteralPath ./settings.ton -Strict
$doc.GetValue('/server/port')
$doc.SetValue('/server/port', 8080)
if (!(Test-Ton $doc)) {
    $doc.Validate().Errors
    throw 'Invalid configuration'
}
$doc | Export-Ton ./updated.ton
```

`Import-Ton` and `ConvertFrom-Ton` return editable TON documents. Edit that document to retain comments, class information and embedded schemas. Comments can move to the beginning of the file. Validation may apply defaults. External schema paths are not fetched.

## Work with text and PowerShell objects

```powershell
$settings = [ordered]@{ server = @{ port = 8080 }; tags = @('blue', 'prod') }
$text = $settings | ConvertTo-Ton
$text | Format-Ton -Compress
$text | ConvertFrom-Ton -Strict | Test-Ton
Test-Ton -LiteralPath ./settings.ton -Strict
```

Pass one complete object per pipeline record. For multiline text use `Get-Content -Raw`. The root must be an object. Dictionaries and custom objects can contain arrays. Use `-Strict` when parsing to reject duplicate keys before they collapse to the last value.

`Test-Ton` returns false for invalid syntax or schema violations. File errors terminate the command. `Export-Ton` accepts one document per destination, writes UTF-8 without a BOM and requires `-Force` to replace an existing file. Preview a write with `-WhatIf`.

```powershell
$settings | Export-Ton -LiteralPath './settings[1].ton' -Force -WhatIf
```
