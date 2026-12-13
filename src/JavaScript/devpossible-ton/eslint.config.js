import js from '@eslint/js';
import ts from '@typescript-eslint/eslint-plugin';

export default [
  js.configs.recommended,
  ts.configs['flat/base'],
  ts.configs['flat/eslint-recommended'],
  {
    files: ['**/*.ts'],
    rules: {
      // Use the rule that understands TypeScript enums and type signatures.
      'no-unused-vars': 'off',
      '@typescript-eslint/no-unused-vars': ['error', { argsIgnorePattern: '^_' }]
    }
  },
  {
    files: ['tests/package.mjs'],
    languageOptions: { globals: { process: 'readonly', console: 'readonly' } }
  }
];
