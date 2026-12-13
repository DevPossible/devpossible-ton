#Requires -Version 7.0
<# Validate a proposed Git commit or a complete message from git log --format=%B. #>
[CmdletBinding()]
param(
    [Parameter(Mandatory, ParameterSetName = 'File')][string]$MessageFile,
    [Parameter(Mandatory, ParameterSetName = 'Text')][AllowEmptyString()][string]$Message
)

$ErrorActionPreference = 'Stop'
if ($PSCmdlet.ParameterSetName -eq 'File') {
    $Message = Get-Content -LiteralPath $MessageFile -Raw -Encoding utf8
    # Exclude the verbose diff below Git's scissors marker before removing editor comments.
    $Message = ($Message -split '(?m)^.*? ------------------------ >8 ------------------------\r?$', 2)[0]
    $lines = @($Message | git stripspace --strip-comments)
    if ($LASTEXITCODE) { throw 'Git could not clean the commit message.' }
} else {
    $lines = @($Message -split '\r?\n' | Where-Object { !$_.StartsWith('#') })
}

# Keep the supported types in sync with conventions.commit.types in aa.config.yaml.
if ($lines -match '^(Co-Authored-By|Generated-By|Generated with|Signed-off-by):?.*(noreply@(anthropic|openai|github)\.com|\b(claude|copilot|gpt|gemini|agent)\b)') {
    throw 'AA-SDLC commits carry no agent attribution (O-17, R-31).'
}
$types = 'feat|fix|docs|style|refactor|perf|test|build|ci|chore'
$header = '^(?<type>' + $types + ')(?:\([^()\s]+\))?(?<bang>!)?: (?<subject>\S.*)$'
if (!$lines.Count -or $lines[0] -cnotmatch $header) {
    throw "Expected a Conventional Commit such as 'fix(parser): retain comments'. Allowed types: $types."
}
$result = [pscustomobject]@{
    Type     = $Matches.type
    Breaking = $Matches.ContainsKey('bang') -or [bool]($lines -cmatch '^BREAKING[ -]CHANGE:[ \t]+\S')
    Ticket   = ''
    Subject  = $Matches.subject.TrimEnd()
}
$ticket = [regex]::Match(($lines -join ' '), '\bTON-[1-9][0-9]*\b')
if (!$ticket.Success) { throw 'Include a Jira ticket such as TON-123 in the commit message.' }
$result.Ticket = $ticket.Value
$result
