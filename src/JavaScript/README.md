# DevPossible.Ton - JavaScript/TypeScript Library

**Developed by DevPossible, LLC**
**Contact: support@devpossible.com**
**GitHub: https://github.com/DevPossible/DevPossible.Ton**

JavaScript/TypeScript implementation of the TON (Text Object Notation) parser, serializer, and validator.

## Installation

```bash
npm install @devpossible/ton
```

or with Yarn:

```bash
yarn add @devpossible/ton
```

## Quick Start

```javascript
import { parse, stringify } from '@devpossible/ton';

const config = parse('{ name = "My App", features = ["auth", "logging"] }');
config.features.push('reports');
console.log(stringify(config));
```

CommonJS callers can use `const { parse, stringify } = require('@devpossible/ton')`.
For editing typed documents, preserving comments and validating embedded schemas, see
[the package guide](devpossible-ton/README.md).

## Development

Run these commands in `src/JavaScript/devpossible-ton`.

```bash
# Install dependencies
npm ci

# Build the library
npm run build

# Run tests
npm test

# Install the packed artifact in a temporary consumer and test ESM, CommonJS and TypeScript
npm run test:package

# Run tests with coverage
npm run test:coverage

# Lint code
npm run lint

# Format code
npm run format
```

## Project Structure

```
devpossible-ton/
├── src/               # TypeScript source files
│   ├── lexer/         # Tokenizer
│   ├── parser/        # Parser
│   ├── serializer/    # Serializer
│   ├── validator/     # Schema validator
│   └── models/        # Data models
├── dist/              # Compiled JavaScript
├── tests/             # Test files
../devpossible-ton-samples/  # Usage examples
```

## Examples

After building, run `node ../devpossible-ton-samples/basic-usage.js`.

## Testing

The library includes comprehensive test coverage:

```bash
npm test              # Run all tests
npm run test:watch    # Run tests in watch mode
npm run test:coverage # Generate coverage report
```

## License

MIT License - Copyright © 2024 DevPossible, LLC

## Contributing

Contributions are welcome! Please feel free to submit a Pull Request.

- **Repository**: https://github.com/DevPossible/DevPossible.Ton
- **Issues**: https://github.com/DevPossible/DevPossible.Ton/issues
- **Pull Requests**: https://github.com/DevPossible/DevPossible.Ton/pulls

## Support

**DevPossible, LLC**
- **Email**: support@devpossible.com
- **GitHub**: https://github.com/DevPossible/DevPossible.Ton
- **Documentation**: https://tonspec.com

---

**© 2024 DevPossible, LLC. All rights reserved.**
