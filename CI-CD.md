# TON verification and package delivery

The workflows in `.github/workflows` run on GitHub Actions. A GitLab checkout needs a GitHub mirror with Actions enabled or a separately configured GitLab pipeline. Committing workflow files alone does not configure a mirror or trigger an upload.

## Local verification

Run these commands in PowerShell 7 at the repository root. Use a clean checkout and the SDKs required by `initialize.ps1`. The publisher consumes the exact output of `pack.ps1`.

```powershell
./update-version.ps1 -Check
./initialize.ps1
./pack.ps1
```

Packaging builds, lints and runs the test suite. It produces a checksum manifest and versioned archives in `.dist/<full Git commit ID>/`. Output from a dirty smoke build is ineligible for release. The publisher selects the expected NuGet package, npm tarball, Python wheel and source archive by their exact names. Go and Rust distribution use separate processes.

## Version changes

See [Go and Rust releases](docs/native-releases.md) for the module tag, crate version, lockfiles and local rehearsals. The Go archive and Rust crate are exercised by fresh consumers during packaging. They use separate release procedures.

`version.json` separates `library_version` from the TON format's `ton_spec_version`. Only a release change should update the library version. On the release branch, use an explicit version or omit `-Version` to increment the patch number. Review the diff before committing.

```powershell
./update-version.ps1 -Version 0.2.0
./update-version.ps1 -Check -CompareTo 0.1.8
git diff
```

The script updates the library version, the C# project and its README package reference, the npm manifest and lockfile through npm, and the Python package version in `setup.py`. The optional `-Commit` requires a clean index and clean version files. It commits only those six files and never pushes. The Python project gets its version from setup metadata. The checker leaves Python type-checker settings and the TON specification version untouched.

| NuGet and npm | PyPI |
| --- | --- |
| `1.2.3-alpha` | `1.2.3a0` |
| `1.2.3-beta.2` | `1.2.3b2` |
| `1.2.3-rc.1` | `1.2.3rc1` |
| `1.2.3` | `1.2.3` |

The supported suffixes are `alpha`, `beta` and `rc`, optionally followed by a period and a positive integer. Builds and tests never increase a version.

## Workflow gates

- `build.yml` runs repository checks on pushes and pull requests to `main` and `dev`.
- Both build and publish call `python-compatibility.yml`. Python 3.8 through 3.11 must pass before the publishing job can upload anything. The full package build uses Python 3.12.
- `version-check.yml` checks package metadata on every pull request to `main`. If the library version changed, it must exceed the base version. A separate copy exercises the version updater and prerelease conversion.
- `publish.yml` runs on a push changing `version.json` on `main`. It requires an increase over the previous commit. A manual dispatch on `main` can constrain the expected version. It cannot override committed versions.
- The first release job initializes the checkout and packages the tested commit without registry credentials. The second downloads the same artifacts, verifies checksums and runs Twine's strict metadata checks before uploading. The release job creates a GitHub release only after all three registries succeed. Versions beginning with `0.` or containing a prerelease label are marked as GitHub prereleases. npm uses the `next` tag for suffixed versions.

## Credentials and recovery

Set the GitHub Actions secrets `NUGET_API_KEY`, `NPM_TOKEN` and `PYPI_API_TOKEN` with permissions for these packages only. The upload step passes them as `NUGET_API_KEY`, `NPM_TOKEN` and `PYPI_TOKEN`. Only the GitHub release job receives write access to repository contents.

A local rehearsal after a clean pack can run `./publish.ps1 -SkipBuild -DryRun` without credentials. This validates artifact selection and hashes. It does not upload anything or check registry permissions. For actual publication the local script also needs Twine on the selected Python interpreter. Test mode requires an explicit non-production npm registry whenever JavaScript is selected. A failed upload or duplicate version stops the process.

Registry uploads are independent. After a failure, check [NuGet](https://www.nuget.org/packages/DevPossible.Ton/), [npm](https://www.npmjs.com/package/@devpossible/ton) and [PyPI](https://pypi.org/project/devpossible-ton/) for the exact release version before retrying. Reuse the verified artifact set and select only the missing language with `-Language CSharp`, `-Language JavaScript` or `-Language Python`. Check both Python files individually before recovery. Never assume a permission error means a version already exists.
