import { readFileSync } from 'fs';
import { join } from 'path';
import { INITIAL, parseRawGrammar, Registry } from 'vscode-textmate';
import { createOnigScanner, createOnigString, loadWASM } from 'vscode-oniguruma';

const grammarPath = join(__dirname, '../syntaxes/ton.tmLanguage.json');

/** The innermost scope of every non-blank piece of text, as VS Code would colour it. */
async function scopes(text: string): Promise<[string, string][]> {
  const wasm = readFileSync(require.resolve('vscode-oniguruma/release/onig.wasm'));
  await loadWASM(wasm.buffer.slice(wasm.byteOffset, wasm.byteOffset + wasm.byteLength) as ArrayBuffer).catch(() => undefined);
  const registry = new Registry({
    onigLib: Promise.resolve({ createOnigScanner, createOnigString }),
    loadGrammar: async () => parseRawGrammar(readFileSync(grammarPath, 'utf8'), grammarPath)
  });
  const grammar = (await registry.loadGrammar('source.ton'))!;
  let state = INITIAL;
  const result: [string, string][] = [];
  for (const line of text.split('\n')) {
    const tokens = grammar.tokenizeLine(line, state);
    state = tokens.ruleStack;
    for (const token of tokens.tokens) {
      const piece = line.slice(token.startIndex, token.endIndex).trim();
      if (piece) result.push([piece, token.scopes[token.scopes.length - 1].replace(/\.ton$/, '')]);
    }
  }
  return result;
}

const scopeOf = (list: [string, string][], piece: string) => list.find(item => item[0] === piece)?.[1];

test('scopes data syntax', async () => {
  const found = await scopes([
    "#@ tonVersion = '1'",
    '{(person) // note',
    "  name:string = $'Ada', @at = 0xFF, 2024goals = 1.5e3,",
    '  id = {550e8400-e29b-41d4-a716-446655440000}, on = true, none = null,',
    '  role = |dev|lead|, "quoted key" = """',
    '  text',
    '  """',
    '}'
  ].join('\n'));
  expect(scopeOf(found, '#@')).toBe('keyword.control.directive.header');
  expect(scopeOf(found, 'person')).toBe('entity.name.type.class');
  expect(scopeOf(found, 'name')).toBe('variable.other.property');
  expect(scopeOf(found, 'string')).toBe('support.type');
  expect(scopeOf(found, '$')).toBe('keyword.operator.type-hint');
  expect(scopeOf(found, '0xFF')).toBe('constant.numeric.hex');
  expect(scopeOf(found, '2024goals')).toBe('variable.other.property');
  expect(scopeOf(found, '1.5e3')).toBe('constant.numeric.decimal');
  expect(scopeOf(found, '{550e8400-e29b-41d4-a716-446655440000}')).toBe('constant.other.guid');
  expect(scopeOf(found, 'true')).toBe('constant.language.boolean');
  expect(scopeOf(found, 'null')).toBe('constant.language.null');
  expect(scopeOf(found, 'lead')).toBe('variable.other.enummember');
  expect(scopeOf(found, '"quoted key"')).toBe('variable.other.property');
  expect(scopeOf(found, 'text')).toBe('string.quoted.triple.double');
  expect(scopeOf(found, 'note')).toBe('comment.line.double-slash');
});

test('scopes schema syntax', async () => {
  const found = await scopes([
    '#! {(person)',
    '  /contact/email = string(required, maxLength(5)),',
    '  /*/role = enum:kind',
    '}',
    '#! enumSet(kind) [alpha, beta]',
    '{ after = 1 }'
  ].join('\n'));
  expect(scopeOf(found, '#!')).toBe('keyword.control.directive.schema');
  expect(scopeOf(found, 'email')).toBe('variable.other.property');
  expect(scopeOf(found, 'string')).toBe('support.type');
  expect(scopeOf(found, 'maxLength')).toBe('support.function.constraint');
  expect(scopeOf(found, '/*')).toBe('keyword.operator.wildcard');
  expect(scopeOf(found, 'kind')).toBe('entity.name.type.enum');
  expect(scopeOf(found, 'beta')).toBe('variable.other.enummember');
  // The declarations close properly: what follows is data again.
  expect(scopeOf(found, 'after')).toBe('variable.other.property');
});
