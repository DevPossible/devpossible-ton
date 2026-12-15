# DevPossible.Ton - JavaScript / TypeScript Library

**Developed by DevPossible, LLC**  
**Contact: support@devpossible.com**

JavaScript/TypeScript implementation of the TON (Text Object Notation) parser, serializer, formatter, and validator.

## Installation

```bash
npm install @devpossible/ton
```

or

```bash
yarn add @devpossible/ton
```

## Quick Start

```javascript
import { parse, stringify } from '@devpossible/ton';

const data = parse('// rationale\n{ id = "tie" }', { strictDuplicateKeys: true });
data.id = 'edited';
console.log(stringify(data));
```

CommonJS consumers can use `const { parse, stringify } = require('@devpossible/ton')`.
Both entry points include TypeScript declarations.

The parser accepts TON assignments and JSON-style colons. Pretty and compact output use
`=`. For older consumers you can explicitly select `propertySeparator: ': '` on
`TonSerializer`. In normal mode the last occurrence of a duplicate key wins. Use
`strictDuplicateKeys: true` to reject the second occurrence, including in nested objects.
Other parser options include `allowComments`, `allowTrailingCommas` and `maxDepth`
(the default nesting limit is 512).

## Editing and validating documents

```javascript
import { TonParser, TonSerializer, TonValidator } from '@devpossible/ton';

const source = '// rationale\n{(ldl) id = 1}\n#! {(ldl) /id = string(required) }';
const document = new TonParser({ strictDuplicateKeys: true }).parse(source);
const validator = new TonValidator();
console.log(validator.validate(document).errors); // Type mismatch at /id

document.rootObject.set('id', 'tie');
if (validator.validate(document).valid) {
  console.log(new TonSerializer({ indentSize: 2 }).serialize(document));
}
```

A document retains its parsed schemas and the original declaration text. Validation
uses the embedded schema for the root class or an unnamed schema. An explicit schema
passed to the validator takes precedence. Set `validate: true` on the parser to
throw on the first validation error. Supported embedded constraints include
`required`, `min`, `max`, `range`, `minLength`, `maxLength`, `minCount`, `maxCount`,
`unique`, `sorted` and `nonEmpty`. Unsupported constraint syntax raises a parse error.
The serializer reuses parsed declaration text. It does not regenerate declarations
from changes to the in-memory schema collection.

Comments before and inside the data are grouped in source order above the output.
Set `preserveComments: false` on the serializer to omit those comments. Formatting
changes source layout and can change a raw file hash. The convenience functions retain
comment and schema text while editing the same returned object or array. Copies, JSON
conversion and scalar values cannot carry that metadata. Prefer `TonParser` and
`TonSerializer` for typed documents.

## Files and formatting

```javascript
import { readFile, writeFile } from 'fs/promises';
import { TonFormatter, TonFormatStyle } from '@devpossible/ton';

const input = await readFile('config.ton', 'utf8');
const formatted = TonFormatter.formatString(input, TonFormatStyle.Pretty);
await writeFile('config.formatted.ton', formatted, 'utf8');
```

## Editor tooling

`parseSyntax(text)` returns an error-tolerant syntax tree with a source range on every node,
and keeps reading after an error. `formatPreserving(text)` changes only the whitespace, so
comments, number formats and strings stay as written; it returns a document with syntax
errors unchanged. `TonParser` remains the authority on whether a document is valid.

## API Reference

### Core Classes

- **`TonDocument`** - Represents a complete TON document with header, root object, and schemas
- **`TonObject`** - Represents an object with properties and child objects
- **`TonValue`** - Represents a typed value with conversion methods
- **`TonParser`** - Parses TON content from various sources
- **`TonSerializer`** - Serializes TON objects to string format
- **`TonFormatter`** - Formats existing TON content with different styles
- **`TonValidator`** - Validates TON documents against schemas

### Key Enumerations

- **`TonValueType`** - Types of TON values (String, Integer, Float, Boolean, etc.)
- **`TokenType`** - Token types used by the lexer
- **`ValidationRuleType`** - Types of validation rules
- **`TonFormatStyle`** - Formatting styles (Compact, Pretty)

## Requirements

- Node.js 14.0.0 or later
- ES2020 support for browser bundles

## License

MIT License - Copyright © 2024 DevPossible, LLC

## Support

**DevPossible, LLC**  
Website: [devpossible.com](https://www.devpossible.com)  
Email: support@devpossible.com  
TON Specification: [tonspec.com](https://tonspec.com)

---

**© 2024 DevPossible, LLC. All rights reserved.**
