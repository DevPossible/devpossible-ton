#Requires -Version 7.0
<#
.SYNOPSIS
    Calculate a TON package version from the highest reachable release and its subsequent commits.
.DESCRIPTION
    Read-only. Run in a complete Git checkout. Use -ExcludeCurrentTag when
    verifying a release already tagged at the requested revision.
#>
[CmdletBinding()]
param(
    [ValidateSet('auto', 'stable', 'alpha', 'beta', 'rc')][string]$Channel = 'auto',
    [string]$Revision = 'HEAD',
    [string]$BaseTag,
    [switch]$ExcludeCurrentTag
)
$ErrorActionPreference = 'Stop'

function Get-TonGitOutput {
    param([string[]]$Arguments)
    $result = git @Arguments
    if ($LASTEXITCODE) { throw "git $($Arguments -join ' ') failed." }
    $result
}

if ((Get-TonGitOutput @('rev-parse', '--is-shallow-repository')) -eq 'true') {
    throw 'Release calculation requires full history and tags. Fetch with --unshallow --tags.'
}
$head = Get-TonGitOutput @('rev-parse', '--verify', '--end-of-options', "$Revision^{commit}")
# On Unix a native command argument of v* can expand to version.json.
# Filter the raw ref names below, independently of working tree contents.
$tags = @(Get-TonGitOutput @('tag', '--merged', $head))
if ($ExcludeCurrentTag) {
    $current = @(Get-TonGitOutput @('tag', '--points-at', $head))
    $tags = @($tags | Where-Object { $_ -cnotin $current })
}
$releases = @($tags | Where-Object {
    $_ -cmatch '^v\d+\.\d+\.\d+(-(alpha|beta|rc)(\.[1-9]\d*)?)?$'
} | Sort-Object { [semver]$_.Substring(1) } -Descending)
if (!$releases.Count) { throw "No reachable TON release tag before $Revision." }
if ($BaseTag -and $BaseTag -cnotin $releases) { throw "Unreachable release tag $BaseTag." }
if (!$BaseTag) { $BaseTag = $releases[0] }
$base = [semver]$BaseTag.Substring(1)

# NUL cannot occur in Git messages. Read the entire range in one Git invocation.
$log = Get-TonGitOutput @('log', '--no-merges', '--format=%H%x00%B%x00', "refs/tags/$BaseTag..$head")
$fields = ($log -join [Environment]::NewLine).Split([char]0)
$rank = 0
$commits = @(for ($i = 0; $i + 1 -lt $fields.Count; $i += 2) {
    $hash = $fields[$i].Trim()
    try {
        $entry = & "$PSScriptRoot/Test-CommitMessage.ps1" -Message $fields[$i + 1]
    } catch {
        throw "Invalid commit $hash. $($_.Exception.Message)"
    }
    $level = if ($entry.Breaking) { 3 } elseif ($entry.Type -eq 'feat') { 2 }
        elseif ($entry.Type -in 'fix', 'perf') { 1 } else { 0 }
    $rank = [Math]::Max($rank, $level)
    [pscustomobject]@{ Hash = $hash; Type = $entry.Type; Breaking = $entry.Breaking
        Ticket = $entry.Ticket; Subject = $entry.Subject }
})

$channels = @('alpha', 'beta', 'rc', 'stable')
$previous = if ($base.PreReleaseLabel) { $base.PreReleaseLabel.Split('.')[0] } else { 'stable' }
$Channel = $Channel.ToLowerInvariant()
if ($Channel -eq 'auto') { $Channel = $previous }
$core = "$($base.Major).$($base.Minor).$($base.Patch)"
$next = $core
if ($rank -eq 3 -and (!$base.PreReleaseLabel -or $base.Minor -or $base.Patch)) {
    $next = "$($base.Major + 1).0.0"
} elseif ($rank -eq 2 -and (!$base.PreReleaseLabel -or $base.Patch)) {
    $next = "$($base.Major).$($base.Minor + 1).0"
} elseif ($rank -eq 1 -and !$base.PreReleaseLabel) {
    $next = "$($base.Major).$($base.Minor).$($base.Patch + 1)"
}

# Keep the core version during a prerelease series. A stronger change can
# advance the target, e.g. a feature during 1.2.4-beta.2 starts 1.3.0-beta.1.
$sameSeries = $next -eq $core -and $base.PreReleaseLabel
if ($sameSeries -and $channels.IndexOf($Channel) -lt $channels.IndexOf($previous)) {
    throw "Cannot move $BaseTag back to $Channel."
}
if (!$rank -and (!$base.PreReleaseLabel -or $Channel -eq $previous)) {
    $next = $base.ToString()
} elseif ($Channel -ne 'stable') {
    $sequence = 1
    if ($sameSeries -and $Channel -eq $previous) {
        $sequence += [int]$base.PreReleaseLabel.Split('.')[1]
    }
    $next = "$next-$Channel.$sequence"
}
[pscustomobject]@{
    BaseTag = $BaseTag
    Revision = $head
    Bump = @('none', 'patch', 'minor', 'major')[$rank]
    Version = $next
    Tag = "v$next"
    Commits = $commits
}
