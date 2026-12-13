# Native distribution for TON

[TON-4](https://devpossible.atlassian.net/browse/TON-4) adds two independent alpha libraries. npm distributes the JavaScript implementation. Go uses a module version in Git and Rust uses a crate on crates.io. Neither native package is uploaded by `publish.ps1`.

## Before a release

1. Review the [alpha limitations](review.md), select a release commit and confirm the version is unused. The native versions are independent of the three packages managed by `update-version.ps1`. The examples use 0.1.8 to match the current source. They do not imply an available release.
2. Run `./initialize.ps1` and `./pack.ps1` from a clean checkout. Inspect `.dist/<commit>/SHA256SUMS` and verify the source links, license and contents. This also imports the Go archive and crate in isolated consumers.
3. Confirm that the approved commit is visible in the [public repository](https://github.com/DevPossible/devpossible-ton). A private GitLab push alone cannot serve the public module path. Keep registry credentials out of the checkout and build logs.

## Go

The [module](../src/Go/go.mod) lives in a subdirectory, so the [Go tag prefix](https://go.dev/ref/mod#vcs-version) must include its exact relative path. For version 0.1.8 the tag is `src/Go/v0.1.8`. A repository-level `v0.1.8` tag identifies a different module. The archive from the local build is for inspection.

After release approval, create and push that prefixed tag on the public repository at the approved commit. Follow the [Go publication guide](https://go.dev/doc/modules/publishing). In a fresh Go module without a local replacement, verify the release with

```sh
go get github.com/DevPossible/devpossible-ton/src/Go@v0.1.8
go list -m github.com/DevPossible/devpossible-ton/src/Go
```

Compile and run the [example](../src/Go/README.md). Never retarget a released version. Publish corrections under a new tag.

## Rust

The [manifest](../src/Rust/Cargo.toml) declares a crate named `devpossible-ton`. The Rust import is `devpossible_ton`. When changing its version, refresh both Cargo lockfiles in `src/Rust` and `tests/e2e/rust`. Review the diff, build with `--locked`, and inspect the release archive.

```sh
cargo package --list --locked --manifest-path src/Rust/Cargo.toml
cargo publish --dry-run --locked --manifest-path src/Rust/Cargo.toml
```

The dry run tests packaging and compilation. Check name availability or ownership and account permissions separately. After release approval, follow the [Cargo publishing guide](https://doc.rust-lang.org/cargo/reference/publishing.html) and run the same publish command without `--dry-run` from the approved commit. Verify the published version in a new consumer with `cargo add devpossible-ton@=0.1.8` and the [example](../src/Rust/README.md). Treat published versions as permanent.
