#Requires -Version 7.0
# TON-2. Read AA feature tables from Confluence, then pull only approved scenarios.
[CmdletBinding()]
param([switch]$Check)
$ErrorActionPreference = 'Stop'
Import-Module "$PSScriptRoot/aa-sdlc/AaFeatures.psm1" -Force
$pages = Get-Content "$PSScriptRoot/requirements.json" -Raw | ConvertFrom-Json -AsHashtable
$root = Join-Path $PSScriptRoot '../test/gherkin'

function ConvertTo-PageMarkdown([string]$Storage) {
    # Confluence returns XHTML with named HTML entities, which XML does not recognize.
    $xml = $Storage -replace '&(?!amp;|lt;|gt;|quot;|apos;)[a-zA-Z]+;', {
        [Net.WebUtility]::HtmlDecode($_.Value)
    }
    [xml]$document = "<page>$xml</page>"
    $started = $false
    foreach ($node in $document.DocumentElement.ChildNodes) {
        if ($node.LocalName -eq 'table') {
            $started = $true
            foreach ($row in $node.SelectNodes('.//tr')) {
                $cells = foreach ($cell in $row.SelectNodes('th|td')) {
                    $cell.InnerText.Replace('|','\|')
                }
                '| ' + ($cells -join ' | ') + ' |'
                if ($row.SelectSingleNode('th')) { '| ' + ((@('---') * $cells.Count) -join ' | ') + ' |' }
            }
            ''
        } elseif ($started) {
            switch ($node.LocalName) {
                h2 { "## $($node.InnerText)" }
                h3 { "### $($node.InnerText)" }
                p  { $node.InnerText }
                default { throw "Unexpected feature page element $($node.LocalName)" }
            }
        }
    }
}

function Expand-StepArguments([string]$Text) {
    # AA 0.6 tables have one line per step. Keep multiline inputs as JSON strings
    # on the page and restore native Gherkin arguments, including TON triple quotes.
    $header, $checksum, $body = $Text -split "`n",3
    $body = $body -creplace '(?m)^(    .+?) \[(doc|table)\] (.+)$', {
        $step, $kind, $json = $_.Groups[1..3].Value
        $value = ConvertFrom-Json -InputObject $json
        if ($value -isnot [string]) { throw 'Step argument must be a JSON string' }
        $lines = ($value -split "`n" | ForEach-Object { if ($_) { "      $_" } else { '' } }) -join "`n"
        if ($kind -eq 'doc') {
            $fence = '      ```'
            $lines = "$fence`n$lines`n$fence"
        }
        "$step`n$lines"
    }
    $body = $body -creplace '(?m)^  (@TON-\d+ .*?@([A-Z]+-[A-Z0-9]+-\d+) @F-\d+-\d+)$', "  # @TestID: `$2`n  `$1"
    "$header`n# Checksum: $(Get-FeatureChecksum -Body $body)`n$body"
}

$changes = @{}
foreach ($name in $pages.Keys) {
    $id = $pages[$name].id
    $page = acli confluence page view --id $id --body-format storage --json | ConvertFrom-Json
    if ($LASTEXITCODE -or $page.id -ne $id -or $page.parentId -ne '65962011' -or
        $page._links.base -ne 'https://devpossible.atlassian.net/wiki') {
        throw "Cannot verify $name under the TON Requirements page"
    }
    $markdown = (ConvertTo-PageMarkdown $page.body.storage.value) -join "`n"
    $url = "https://devpossible.atlassian.net/wiki/spaces/TF/pages/$id"
    $text = ConvertFrom-FeaturePage -Markdown $markdown -Source $url -Version $page.version.number
    if (!$text -or $text.Split("`n")[2] -notmatch "@$($pages[$name].feature)$") {
        throw "Missing or incorrect feature on $url"
    }
    $expected = Expand-StepArguments $text
    $path = Join-Path $root "$name.feature"
    if (!(Test-Path $path) -or (Get-Content $path -Raw).Replace("`r`n","`n") -cne $expected) {
        $changes[$path] = $expected
    }
}
if ($Check -and $changes.Count) { throw "Stale feature files: $($changes.Keys -join ', ')" }
foreach ($path in $changes.Keys) {
    Set-Content -LiteralPath $path -Value $changes[$path] -Encoding utf8 -NoNewline
}
Write-Host "Checked $($pages.Count) pages. Updated $($changes.Count) features."
