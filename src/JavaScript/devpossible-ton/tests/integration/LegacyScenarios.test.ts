import { TokenType, TonLexer } from '../../src/lexer/TonLexer';
import { TonParser } from '../../src/parser/TonParser';
import { TonValidator } from '../../src/validator/TonValidator';

const guid = '550e8400-e29b-41d4-a716-446655440000';

describe('TON-2 array and parser scenarios', () => {
  const parser = new TonParser();

  test.each([
    ['ARR-BASIC-004 F-001-04', 'flags', '[true, false, true]', [true, false, true]],
    ['PRS-BASIC-005 F-008-06', 'items', "[1, 'text', true, null]", [1, 'text', true, null]],
    ['PRS-NESTED-002 F-008-07', 'matrix', '[[1, 2], [3, 4]]', [[1, 2], [3, 4]]],
    ['ARR-NESTED-002 F-001-07', 'deep', '[[[1,2],[3,4]],[[5,6],[7,8]]]',
      [[[1, 2], [3, 4]], [[5, 6], [7, 8]]]],
    ['ARR-COMPLEX-001 F-001-08', 'users',
      "[{name='Alice', age=30}, {name='Bob', age=25}, {name='Charlie', age=35}]",
      [{ name: 'Alice', age: 30 }, { name: 'Bob', age: 25 }, { name: 'Charlie', age: 35 }]],
    ['ARR-MULTILINE-001 F-001-19', 'descriptions',
      "['''First item\nwith multiple lines''', '''Second item\nalso multi-line''']",
      ['First item\nwith multiple lines', 'Second item\nalso multi-line']],
    ['ARR-COMMENT-001 F-001-24', 'items',
      '[1, // first item\n2, /* second item */\n3 // last item\n]', [1, 2, 3]]
  ])('%s parses %s', (_, name, source, expected) => {
    expect(parser.parse('{ ' + name + ' = ' + source + ' }').toJSON())
      .toStrictEqual({ [name]: expected });
  });

  test('ARR-ENUM-001 F-001-09 keeps enum types and values', () => {
    const doc = parser.parse('{ statuses = [|active|, |inactive|, |pending|] }');
    const statuses = doc.rootObject.get('statuses');
    expect(doc.toJSON().statuses).toEqual(['active', 'inactive', 'pending']);
    for (let i = 0; i < 3; i++) {
      expect(statuses.getArrayElement(i).getType()).toBe('enum');
    }
  });

  test('ARR-GUID-001 F-001-10 parses unquoted GUIDs', () => {
    const other = '6ba7b810-9dad-11d1-80b4-00c04fd430c8';
    const doc = parser.parse('{ids = [' + guid + ', ' + other + ']}');
    expect(doc.toJSON().ids).toEqual([guid, other]);
    const validator = new TonValidator({ '/ids': { type: 'array', items: { type: 'guid' } } });
    expect(validator.validate(doc).valid).toBe(true);
  });
});

describe('TON-2 lexer scenarios', () => {
  test.each([
    ['LEX-BASIC-010 F-005-11', 'null', TokenType.Null],
    ['LEX-BASIC-011 F-005-12', 'undefined', TokenType.Undefined]
  ])('%s identifies %s', (_, input, type) => {
    expect(new TonLexer(input).tokenize()[0].type).toBe(type);
  });

  test('LEX-BASIC-015 F-005-16 recognizes an unbraced GUID', () => {
    expect(new TonLexer(guid).tokenize()[0]).toMatchObject({ type: TokenType.Guid, value: guid });
  });

  test('LEX-BASIC-016 F-005-17 keeps every array delimiter and value', () => {
    const tokens = new TonLexer('[1, 2, 3]').tokenize();
    expect(tokens.map(token => token.type)).toEqual([
      TokenType.LeftBracket, TokenType.Number, TokenType.Comma, TokenType.Number,
      TokenType.Comma, TokenType.Number, TokenType.RightBracket, TokenType.EndOfFile
    ]);
    expect([tokens[1].value, tokens[3].value, tokens[5].value]).toEqual([1, 2, 3]);
  });

  test.each([
    ['LEX-EDGE-001 F-005-22', '123', TokenType.Number, 123],
    ['LEX-EDGE-002 F-005-24', '"complex-name"', TokenType.String, 'complex-name']
  ])('%s tokenizes key %s', (_, key, type, value) => {
    expect(new TonLexer(key + " = 'value'").tokenize()).toMatchObject([
      { type, value }, { type: TokenType.Equals }, { type: TokenType.String, value: 'value' },
      { type: TokenType.EndOfFile }
    ]);
  });
});

describe('TON-2 multiline scenarios', () => {
  function parseText(body: string): string {
    return new TonParser().parse('{ text = """\n' + body + '\n""" }').toJSON().text;
  }

  test.each([
    ['MLS-EDGE-002 F-006-10', '\tTabbed line 1\n\tTabbed line 2\n\t\tDouble tabbed',
      'Tabbed line 1\nTabbed line 2\n\tDouble tabbed'],
    ['MLS-EDGE-003 F-006-11', '\t One\n\t  Two', 'One\n Two'],
    ['MLS-EDGE-004 F-006-12', '  Line with trailing spaces  \n  Line without',
      'Line with trailing spaces  \nLine without'],
    ['MLS-BASIC-007 F-006-15', '  He said "Hello" and she replied \'Hi\'',
      'He said "Hello" and she replied \'Hi\'']
  ])('%s preserves content after common indentation', (_, body, expected) => {
    expect(parseText(body)).toBe(expected);
  });

  test('MLS-PERF-001 F-006-14 preserves all 10,000 lines', () => {
    const body = Array.from({ length: 10000 }, (_, i) => 'Line ' + i).join('\n');
    expect(parseText(body)).toBe(body);
  }, 5000);
});
