# TON (Text Object Notation)

Editor support for `.ton` files. [TON](https://tonspec.com) is a readable data format with
classes, enums and schemas. This extension is not related to the TON blockchain.

## Features

- Syntax and semantic highlighting, snippets, bracket matching and folding
- Syntax errors, more than one at a time
- Schema validation, using the same validator as the DevPossible TON libraries
- Completion for property names, enum values, class names, types and constraints
- Hover, outline, go to definition, find references and rename
- Format Document that keeps comments, number formats and strings as you wrote them
- **TON: Convert to JSON** and **TON: Convert JSON to TON**

## Schemas

Declare a schema in the document:

```ton
{(person)
    name = 'Ada',
    role = |dev|
}
#! {(person)
    /name = string(required, maxLength(50)),
    /role = enum:role
}
#! enum(role) [dev, lead]
```

Or keep it in its own file and name it in the header, relative to the document:

```ton
#@ tonVersion = '1', @schemaFile = 'schemas/person.ton'
```

Or map files to schemas in your settings, relative to the workspace folder:

```json
"ton.schemas": { "schemas/person.ton": "data/people/*.ton" }
```

A declaration in the document wins over one of the same name in the schema file.

## Settings

| Setting | Default | Purpose |
|---|---|---|
| `ton.validate.enable` | `true` | Report syntax and schema problems |
| `ton.schemas` | `{}` | Schema files for documents without `@schemaFile` |
| `ton.format.maxLineLength` | `100` | Longest one-line object or array Format Document keeps |

## Limits

- Schema validation covers the root object, chosen by its class name. Schemas for nested
  classes drive completion and hover, but are not checked.
- The accepted schema constraints are `required`, `unique`, `sorted`, `nonEmpty`, `min`,
  `max`, `range`, `minLength`, `maxLength`, `minCount` and `maxCount`.
- Comments are `//` and `/* */`.
- Rename changes the open document. Names declared in a schema file are renamed there.

## Development

From this folder: `npm ci`, then `npm test`, `npm run test:e2e` or `npm run test:web` (each downloads VS Code), or
`npm run package` (writes the `.vsix` to the repository's `.dist/`). To try the extension, run
`npm run build`, then `code --extensionDevelopmentPath="$PWD"`.

Releases are published by pushing an `extension-v<version>` tag on `main`.
