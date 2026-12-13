# DevPossible.Ton - Python Library

**Developed by DevPossible, LLC**
**Contact: support@devpossible.com**

Python implementation of the TON (Text Object Notation) parser, serializer, formatter, and validator.

## Installation

```bash
pip install devpossible-ton
```

## Quick Start

```python
import devpossible_ton as ton

# Parse TON data
document = ton.parse("""
{
  name = "My App",
  version = "1.0.0"
}
""")

# Access data
root = document.get_root()
print(root['name'])  # "My App"

# Serialize back to TON
serialized = ton.serialize(document)
print(serialized)

# Format TON files
from devpossible_ton import TonFormatter
formatted = TonFormatter.pretty(serialized)
```

## Features

- TON assignments and JSON-compatible quoted keys with colons
- Programmatic schemas and inline `#!` schemas
- ✅ Code formatter with compact and pretty styles
- ✅ Type annotations and hints
- ✅ Enum and EnumSet support
- ✅ Array support with mixed types
- ✅ Pretty and compact serialization
- ✅ Async file operations
- ✅ Schema collections and definitions

## Advanced Usage

The default serializer and the `pretty()` and `compact()` presets write `=`.
The legacy `format='compact'` and `format='pretty'` arguments retain colon
output. Parsed comments appear in source order above the serialized document.
Set `preserve_comments=False` to omit them. Formatting can change whitespace,
comment placement and file hashes.

Normal parsing retains the last value of a duplicate property. Use
`ton.TonParseOptions(strict_mode=True)` for unambiguous input. Both
`ton-validate FILE` and `ton-format FILE [-o OUTPUT]` use strict parsing.

Convert to JSON with `json.dumps(document.to_json())` or
`json.dumps(document.get_root(), cls=ton.TonJSONEncoder)`. Importing the
package leaves the Python JSON encoder unchanged.

### Schema Validation

Parsing retains embedded schemas. Call `validate` to evaluate them. Passing an
explicit schema selects it instead. A header reference never loads an external
schema automatically.

```python
import devpossible_ton as ton

doc = ton.parse('{(ldl) id = 1}\n#! {(ldl) /id = string(required) }')
result = ton.validate(doc)
assert not result.is_valid
print(result.errors)
```

Embedded schemas support class-specific and root definitions, slash paths,
wildcard object keys, scalar types, arrays, required fields, numeric ranges,
length and count limits, uniqueness, and common formats. Unsupported inline
rules raise `TonParseError`.

```python
from devpossible_ton import (
    TonSchemaDefinition, 
    TonPropertySchema, 
    ValidationRuleType, 
    TonValidationRule
)

# Create a schema
schema = TonSchemaDefinition('User')
name_prop = TonPropertySchema('name', 'string')
name_prop.add_validation(TonValidationRule(ValidationRuleType.REQUIRED))
name_prop.add_validation(TonValidationRule(ValidationRuleType.MIN_LENGTH, 3))
schema.add_property('name', name_prop)
```

### Formatting

```python
from devpossible_ton import TonFormatter, TonFormatStyle
ton_text = "{ name = 'My App' }"

# Format with different styles
compact = TonFormatter.compact(ton_text)
pretty = TonFormatter.pretty(ton_text)
sorted_output = TonFormatter.sorted(ton_text)

# Async formatting
import asyncio
formatted = asyncio.run(TonFormatter.format_file_async('input.ton', TonFormatStyle.PRETTY))
```

### Serialization Options

```python
from devpossible_ton import TonSerializeOptions, TonFormatStyle

# Use presets
options = TonSerializeOptions.compact()
options = TonSerializeOptions.pretty()
options = TonSerializeOptions.optimized()

# Custom options
options = TonSerializeOptions(
    format_style=TonFormatStyle.PRETTY,
    indent_size=2,
    sort_properties=True,
    include_header=True
)
```

## License

MIT License - Copyright © 2024 DevPossible, LLC

## Support

**DevPossible, LLC**
Email: support@devpossible.com

---

**© 2024 DevPossible, LLC. All rights reserved.**
