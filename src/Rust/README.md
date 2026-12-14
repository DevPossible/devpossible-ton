# devpossible-ton

Native Rust support for TON. This crate requires Rust 1.85 or newer.

```sh
cargo add devpossible-ton@=1.0.0
```

To use the local checkout, add the crate to your application’s Cargo.toml and
adjust the path to point at this directory.

```toml
[dependencies]
devpossible-ton = { path = "../devpossible-ton/src/Rust" }
```

## Edit a document

```rust
use devpossible_ton::{Value, parse_strict};

let mut doc = parse_strict(
    "// rationale\n{(ldl) id = 1}\n#! {(ldl) /id = string(required) }"
)?;
assert_eq!(doc.validate(), ["/id must be of type string"]);

if let Value::Object(object) = &mut doc.root {
    object.fields.insert("id".into(), Value::String("tie".into()));
}

assert!(doc.validate().is_empty());
assert_eq!(doc.to_json()["id"], "tie");
let text = doc.serialize();
assert!(text.starts_with("// rationale\n"));
assert_eq!(parse_strict(&text)?, doc);
# Ok::<(), devpossible_ton::ParseError>(())
```

Use `parse_strict` when duplicate keys must be rejected. The default `parse`
keeps the last value at each scope. Both read TON assignments and JSON syntax.
`serialize` and `pretty` emit equals assignments, sort keys, group comments in
source order above the document and retain embedded schemas. Formatting changes
whitespace, comment locations and raw file hashes.

```rust
use devpossible_ton::{format, parse};
let input = r#"{"ports":[80,443]}"#;
let source = format(input)?;
let doc = parse(&source)?;
assert_eq!(doc.serialize(), "{ ports = [80, 443] }");
# Ok::<(), devpossible_ton::ParseError>(())
```

## Supported features and limits

* Objects support class names, instance IDs and child objects. Other values
  include arrays, strings, integer and finite floating point numbers, booleans,
  null, undefined, GUIDs, enums and `$`, `%`, `&` or `^` hints. The parser limits nesting
  and schema paths to 64 levels. Integers span signed 64-bit through unsigned
  64-bit values. Fractional and exponent forms use double precision.
* `Document::validate` checks root and class-specific schemas, nested paths,
  array indices and object or array wildcards such as `/servers/*/port`. Types include
  `string`, `int`, `float`, `bool`, `object`, `array`, `array:int`, `guid`,
  `enum`, `enumSet`, `any` and `null`. Constraints include `required`, `unique`,
  `min`, `max`, `range`, `minLength`, `maxLength`, `minCount` and `maxCount`.
  External schemas are never fetched. Unsupported schema syntax returns a parse
  error. Defaults, conditional validation, regex patterns and named enum
  declarations are unsupported.
* `to_json` omits headers, schemas, comments and hints. It converts undefined
  to null, enum tokens to arrays and GUIDs to strings. The keys `_className`,
  `_instanceId` and `_children` carry metadata when present and take precedence
  over same-named user fields in this projection. Use `serialize` for TON edits.
* When editing the public model, use `Value::String` for arbitrary text. The
  serializer writes class names, GUIDs, enum members, hints and schema names
  as TON tokens and assumes they already conform to the grammar.

## Development

Run `cargo test --locked`, `cargo fmt --check` and
`cargo clippy --locked --all-targets -- -D warnings` in this directory.
`cargo package --locked --allow-dirty` builds and verifies a local crate archive.
