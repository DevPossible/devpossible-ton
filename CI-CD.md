# TON verification and package delivery

The workflows in `.github/workflows` run on GitHub Actions. A GitLab checkout needs a GitHub mirror with Actions enabled or a separately configured GitLab pipeline. Committing workflow files alone does not configure a mirror or trigger an upload.

## Local verification

Run these commands in PowerShell 7 at the repository root. Use a clean checkout and the SDKs required by `initialize.ps1`. The publisher consumes the exact output of `pack.ps1`.

```powershell
./update-version.ps1 -Check
./initialize.ps1
./pack.ps1
```

Packaging builds, lints and runs the test suite. It produces a checksum manifest and versioned archives in `.dist/<full Git commit ID>/`. Output from a dirty smoke build is ineligible for release. Each hosted job verifies the checksums. The Rust job compares Cargo's dry-run archive byte for byte before publication. Go uses a separate module tag.

## Conventional Commits and release versions

[TON-8](https://devpossible.atlassian.net/browse/TON-8) connects the package version to Git history. Run `./initialize.ps1` to install the project hooks. The installer preserves custom hooks and saves the original AA-SDLC 0.6.0 hook when migrating it. CI independently checks non-merge commits. A valid message includes a type from `aa.config.yaml`, an optional scope, a description and a TON ticket. For example

```text
fix(parser): preserve quoted identifiers

TON-3
```

Use a complete checkout with all tags. The calculator chooses the highest reachable root release tag and reads every non-merge commit after it. Go subdirectory tags are excluded. The strongest signal wins once per release.

| Commit | Stable version change |
| --- | --- |
| `!` before the colon or a `BREAKING CHANGE:` or `BREAKING-CHANGE:` footer | Major |
| `feat` | Minor |
| `fix`, `perf` | Patch |
| `build`, `ci`, `chore`, `docs`, `refactor`, `style`, `test` | No standalone release |

The default channel follows the last release. Select `-Channel alpha`, `beta`, `rc` or `stable` explicitly to change it. After `v0.1.8`, a feature with `-Channel alpha` produces `0.2.0-alpha.1`. A subsequent fix produces `0.2.0-alpha.2`. Promote that line to `0.2.0-beta.1`, `0.2.0-rc.1` or `0.2.0` without another core bump. A stronger change can advance the target during a prerelease. Existing tags stay immutable.

## Preparing a release

Run the preview first. The following commands illustrate the first alpha from the previous stable tag.

```powershell
$plan = ./scripts/Get-ReleaseVersion.ps1 -Channel alpha
$plan | Select-Object BaseTag, Bump, Version, Tag
$plan.Commits | Format-Table Ticket, Type, Breaking, Subject
./update-version.ps1 -Channel alpha
./update-version.ps1 -Check -FromCommits
git diff
```

The updater synchronizes `version.json`, the C# package and README, npm manifest and lock, Python setup, Rust manifest and both Cargo locks. It leaves the TON format version unchanged. Python uses PEP 440, e.g. `0.2.0a1`. The optional `-Version` asserts the calculated result. Use `-Commit -Ticket TON-8` with the applicable ticket to commit only the version files from a clean index. The updater never pushes or tags.

After committing, run `./pack.ps1` on the clean release candidate. Recheck the plan and the version, then create the approved annotated tag on that exact commit. Verify a tagged checkout using `./scripts/Test-ReleaseTag.ps1 -Tag $plan.Tag`. This excludes tags on the selected commit so the new tag cannot serve as its own baseline. See [native distribution](docs/native-releases.md) for Go and Rust.

## Workflow gates

- `build.yml` runs repository checks on pushes to `feat/**`, `main` and `dev` and pull requests to `main` and `dev`. `version-check.yml` checks history, validates package versions and runs isolated Git regression tests. A development branch can retain the last tagged version until the release is prepared.
- `publish.yml` runs on a pushed root version tag. The commit must already be on `main`. Preserve release ancestry when merging. A squash or rebase changes the tested commit identity. Recalculate and retest if history changes.
- The tag must agree with the calculated version and all package metadata. The workflow builds and checks the tagged commit once and passes those archives to the publishing job. Python 3.8 through 3.11 must pass alongside the full Python 3.12 build.
- Uploads cover NuGet, npm, PyPI and crates.io, plus the PowerShell Gallery on stable tags. npm uses `next` for prerelease versions. The GitHub release uses the existing tag after all selected uploads succeed. Versions beginning with `0.` or containing a prerelease label are marked as GitHub prereleases. Go distribution uses a matching subdirectory tag.

## VS Code extension

[TON-10](https://devpossible.atlassian.net/browse/TON-10) adds `extension.yml`, separate from the library release. It tests the [extension](src/JavaScript/devpossible-ton-vscode/) in desktop VS Code and VS Code for the Web and packages the `.vsix`. The extension has its own version. Publish it by setting `version` in its `package.json` and pushing `extension-v<version>` on a commit on `main`. The tag cannot start with `v`, which would start a library release.

Before the first release:

1. Sign in to the Visual Studio Marketplace as an owner of the `DevPossible` publisher.
2. Under Trusted Publishing, create a policy for GitHub Actions with owner `DevPossible`, repository `devpossible-ton`, workflow `extension.yml` and environment `vscode-marketplace`. No secret or variable is needed.
3. Create the `devpossible` namespace on open-vsx.org and set the `OPEN_VSX_TOKEN` secret in the `open-vsx` environment.

## PowerShell Gallery

[TON-9](https://devpossible.atlassian.net/browse/TON-9) packages the [PowerShell module](src/PowerShell/DevPossible.Ton/) from the .NET assembly in the verified NuGet package. Packaging needs PowerShell 7.2 or later and Microsoft.PowerShell.PSResourceGet with `Compress-PSResource` and `Publish-PSResource -NupkgPath`. Install the tooling with `Install-Module Microsoft.PowerShell.PSResourceGet -Scope CurrentUser` if these commands are missing. Consumers only need PowerShell 7.2 or later. The generated module manifest uses the root package version. Preview labels such as `alpha.1` become `alpha1` in the staged manifest. Only stable releases upload to the Gallery.

The module and NuGet packages share a filename but target different registries. The Gallery package lives under `powershell/` in the checked artifact. Both Windows and Linux verify its SHA-256, compare the DLL to NuGet, load the packaged module in a fresh process and run Pester 5.7.1. Zero tests, skips, failures or module coverage below 80% block publication.

To check an existing clean package run from PowerShell with Pester 5.7.1 installed, use

```powershell
$dist = ".dist/$(git rev-parse HEAD)"
./scripts/Test-TonModule.ps1 -Directory $dist
./scripts/Publish-TonModule.ps1 -Directory $dist -WhatIf
```

Before the first stable tag, set `PSGALLERY_API_KEY` as a TON GitHub Actions secret with permission to publish `DevPossible.Ton`. Only the Gallery upload step receives it. `Publish-PSResource -NupkgPath` sends the tested archive without rebuilding. For recovery, check the [Gallery](https://www.powershellgallery.com/packages/DevPossible.Ton) and select `PowerShell` for a missing upload from the original failed run. To roll back a consumer, pin a known working module version and restart PowerShell before loading a different DLL.

## Credentials and recovery

Set the GitHub Actions secrets `NUGET_API_KEY`, `NPM_TOKEN`, `PYPI_API_TOKEN` and `CARGO_REGISTRY_TOKEN` with permissions for these packages only. Each registry receives a separate hosted job. Only its upload step gets its credential. Re-run failed jobs after correcting a credential, preserving the checked artifacts from the same workflow run. Only the GitHub release job receives write access to repository contents.

A local rehearsal after a clean pack can run `./publish.ps1 -SkipBuild -DryRun` without credentials. This validates artifact selection and hashes. It does not upload anything or check registry permissions. For actual publication the local script also needs Twine on the selected Python interpreter. Test mode requires an explicit non-production npm registry whenever JavaScript is selected. A failed upload or duplicate version stops the process.

Registry uploads are independent. After a failure, check [NuGet](https://www.nuget.org/packages/DevPossible.Ton/), [npm](https://www.npmjs.com/package/@devpossible/ton), [crates.io](https://crates.io/crates/devpossible-ton) and [PyPI](https://pypi.org/project/devpossible-ton/) for the exact release version. Check both Python files individually. Never assume a permission error means a version already exists.

To retry one missing upload with the current workflow, run **Publish Packages** manually on `main`. Supply the original failed tag run ID as `source_run` and select its failed `language`. The job checks out the original tag commit and verifies the original hosted archives. For Rust it also compares a fresh Cargo package byte for byte with the verified crate before publishing. If the artifacts have expired or differ, stop and investigate. Keep both release tags unchanged. After recovery, verify all registries and the Go module before creating the GitHub release on the existing tag.

For Python 1.0.0, PyPI permanently reserved both original filenames when the 2025 release was removed. The manual Python retry accepts `numbered_wheel` for this case. Use it only after confirming both reservations and checking that the version is absent. The runner adds wheel build number 1, compares the contents with the verified wheel, and tests an isolated import before uploading. The package version stays 1.0.0. Attach the original verified source distribution to the GitHub release because source archives have no build number. Leave this option off for normal releases.
