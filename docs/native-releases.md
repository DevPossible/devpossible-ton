# Native distribution for TON

[TON-4](https://devpossible.atlassian.net/browse/TON-4) adds two independent alpha libraries. npm distributes the JavaScript implementation. Go uses a module version in Git and Rust uses a crate on crates.io. Neither native package is uploaded by `publish.ps1`.

## Before a release

1. Review the [alpha limitations](review.md) and [release calculation](../CI-CD.md). Both native libraries follow the root release version. The examples below use the first 0.2.0 alpha. Verify that the version is unused.
2. Run `./initialize.ps1` and `./pack.ps1` from a clean checkout. Inspect `.dist/<commit>/SHA256SUMS` and verify the source links, license and contents. This also imports the Go archive and crate in isolated consumers.
3. Confirm that the approved commit is visible in the [public repository](https://github.com/DevPossible/devpossible-ton). A private GitLab push alone cannot serve the public module path. Keep registry credentials out of the checkout and build logs.

## Go

The [module](../src/Go/go.mod) lives in a subdirectory, so the [Go tag prefix](https://go.dev/ref/mod#vcs-version) must include its exact relative path. Pair `v0.2.0-alpha.1` with `src/Go/v0.2.0-alpha.1` on the same commit. The archive from the local build is for inspection.

After release approval, create and push that prefixed tag on the public repository at the approved commit. Follow the [Go publication guide](https://go.dev/doc/modules/publishing). In a fresh Go module without a local replacement, verify the release with

```sh
go get github.com/DevPossible/devpossible-ton/src/Go@v0.2.0-alpha.1
go list -m github.com/DevPossible/devpossible-ton/src/Go
```

Compile and run the [example](../src/Go/README.md). Never retarget a released version. Publish corrections under a new tag.

## Rust

The [manifest](../src/Rust/Cargo.toml) declares a crate named `devpossible-ton`. The Rust import is `devpossible_ton`. The root updater synchronizes the manifest and both Cargo lockfiles. Review the diff, build with `--locked`, and inspect the release archive.

```sh
cargo package --list --locked --manifest-path src/Rust/Cargo.toml
cargo publish --dry-run --locked --manifest-path src/Rust/Cargo.toml
```

GitHub Actions runs the dry run on the tagged commit and compares the resulting crate with the archive from the verification job. Only the subsequent upload step receives `CARGO_REGISTRY_TOKEN`. The [Cargo publishing guide](https://doc.rust-lang.org/cargo/reference/publishing.html) explains ownership and registry permissions. Verify the published version in a new consumer with `cargo add devpossible-ton@=0.2.0-alpha.1` and the [example](../src/Rust/README.md). Treat published versions as permanent.
