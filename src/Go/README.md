# TON for Go

The `ton` package parses, edits, formats and validates Text Object Notation.
It requires Go 1.22 or newer and uses only the standard library.

## Install

```sh
go get github.com/DevPossible/devpossible-ton/src/Go@v1.0.0
```

## Use a local checkout

From another Go module, point a local replacement at this checkout. Adjust
the relative path for your project.

```sh
go mod edit -replace=github.com/DevPossible/devpossible-ton/src/Go=../devpossible-ton/src/Go
go get github.com/DevPossible/devpossible-ton/src/Go@v0.0.0
```

```go
package main

import (
    "fmt"
    "log"

    "github.com/DevPossible/devpossible-ton/src/Go"
)

func main() {
    input := "// rationale\n{(ldl) id = 1}\n#! {(ldl) /id = string(required) }"
    doc, err := ton.Parse(input, ton.ParseOptions{Strict: true})
    if err != nil {
        log.Fatal(err)
    }

    if err := doc.Validate(); err != nil {
        fmt.Println(err) // /id: expected string
    }
    doc.Root.Properties["id"] = "tie"
    if err := doc.Validate(); err != nil {
        log.Fatal(err)
    }

    text, err := doc.Serialize()
    if err != nil {
        log.Fatal(err)
    }
    fmt.Println(text)
}
```

## Behavior and limits

- `ton.Parse` reads one UTF-8 object or array with TON assignments or JSON
  syntax. Later duplicate keys replace earlier values by default.
  `Strict: true` rejects duplicates in every object. `MaxDepth` defaults to
  100 containers and supports up to 512.
- Edit `doc.Root.Properties` or `doc.Array`. Parsed values include `int64`,
  `float64`, `string`, `bool`, `nil`, `ton.Undefined`, `ton.GUID`, `ton.Enum`,
  `ton.EnumSet`, `[]any` and `*ton.Object`. A single member in pipe syntax
  parses as an enum. Array elements and properties can be nested.
- `doc.Data()` returns a JSON-compatible snapshot. Undefined becomes null.
  Metadata uses `_className`, `_instanceId` and `_children`. Explicit fields
  with the same names take precedence in this snapshot.
- `doc.Serialize()` uses equals, preserves embedded schemas, and groups
  comments in source order above the data. Property order is retained.
  Newly added keys are sorted. `ton.Format(input, true)` produces indented
  output with type hints and a default version header. Use `false` for
  compact output. Formatting can change whitespace, comment positions
  and raw hashes.
- `doc.Validate()` checks inline field annotations and embedded schema rules
  after parsing or edits. Class-specific rules apply to matching objects.
  Unclassed rules target the root. Paths can include array indices and
  wildcards. Validation applies declared defaults to absent fields and
  combines violations with paths. Supported constraints include required,
  notNull, nonEmpty, min, max, range, length and count bounds, unique,
  sorted, patterns, and email and URL formats. Object defaults and
  conditional rules are unsupported. External schemas are never fetched.

## Verify and distribute

From this directory run `go vet ./...` and `go test -cover ./...`. The
repository's conformance suite imports this module as an external consumer.

Go resolves module releases from Git. For a release of this submodule,
maintainers use a tag of the form `src/Go/vX.Y.Z`. After that tag is
available, consumers can use
`go get github.com/DevPossible/devpossible-ton/src/Go@vX.Y.Z` with the actual
version. The local source archive alone does not publish a version.

MIT licensed. See [LICENSE](LICENSE).
