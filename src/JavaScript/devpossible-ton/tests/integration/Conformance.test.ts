import {
  parse, stringify, TonFormatter, TonFormatStyle, TonParseError, TonParser,
  TonSerializer, TonValidator
} from '../../src';

describe('TON interoperability', () => {
  // @TestID: MLS-COMPLEX-003 (F-006-07), PRS-KEY-101 (F-012-07)
  test('exchanges escaped multiline text, reserved keys and large exponents', () => {
    for (const fence of ['"""', "'''"]) {
      expect(parse('{text = ' + fence + 'a\n\\\\foo\\t\\u0041' + fence + '}'))
        .toEqual({ text: 'a\n\\foo\tA' });
    }
    const fields = { true: 1, null: 'x', undefined: 2, text: 'a\n\\foo', big: 1e20,
      '123.5': 'A\b\fB\n\u0001', quotes: "'\\\"" };
    const output = stringify(fields, true);
    expect(output).toMatch(/['"]true['"] = 1/);
    expect(output).toContain('1e+20');
    expect(output).toMatch(/['"]123\.5['"] = /);
    expect(output).toContain('A\\b\\fB\\n\\u0001');
    expect(parse(output)).toEqual(fields);
  });

  // @TestID: PRS-SYNTAX-101 (F-012-01)
  test.each(['{id = "tie"}', '{"id": "tie"}'])('writes equals for %s', input => {
    const value = parse(input);
    expect(value).toEqual({ id: 'tie' });
    for (const pretty of [true, false]) {
      const output = stringify(value, pretty);
      expect(output).toContain('id = ');
      expect(parse(output)).toEqual(value);
    }
  });

  // @TestID: PRS-DUP-101 (F-012-02), EDG-ERROR-008, EDG-EDGE-001
  test('strict duplicate checks compare decoded keys within each object', () => {
    const strict = new TonParser({ strictDuplicateKeys: true });
    const source = '{child = [{id = 1,\n "\\u0069d": 2}]}';
    expect(() => strict.parse(source)).toThrow(/line 2, column 2: Duplicate property.*id/);
    expect(() => strict.parse('{@id = 1, "@id" = 2}')).toThrow(/Duplicate property/);
    // @TestID: PRS-BASIC-015 (F-008-18)
    expect(strict.parse('{@id = 1, id = 2}').toJSON()).toEqual({ '@id': 1, id: 2 });
    expect(parse('{@metadata = "test"}')).toEqual({ '@metadata': 'test' });
    // @TestID: SER-BASIC-014 (F-010-18)
    expect(stringify({ '@metadata': 'test' }, false)).toContain('@metadata = ');
    expect(strict.parse('[{id=1},{id=2}]').toJSON()).toEqual([{ id: 1 }, { id: 2 }]);
    expect(parse(source)).toEqual({ child: [{ id: 2 }] });
  });

  // @TestID: SER-COMMENT-101 (F-012-03), SER-COMPLEX-007
  test('document and convenience APIs preserve comments in order through edits', () => {
    const source = '// rationale\r\n{id = 1, /* edit */ url = "https://example.com/*"} // end';
    const doc = new TonParser().parse(source);
    doc.rootObject.set('id', 2);
    const value = parse(source);
    value.id = 2;
    const expected = { id: 2, url: 'https://example.com/*' };
    expect(JSON.stringify(value)).toBe(JSON.stringify(expected));
    for (const output of [stringify(value), stringify(doc), doc.toString(),
      new TonSerializer({ preserveComments: true }).serialize(doc)]) {
      expect(output.match(/\/\/ rationale|\/\* edit \*\/|\/\/ end/g))
        .toEqual(['// rationale', '/* edit */', '// end']);
      expect(parse(output)).toEqual(expected);
    }
    expect(new TonSerializer({ preserveComments: false }).serialize(doc)).not.toContain('rationale');
    const compact = new TonFormatter({ style: TonFormatStyle.Compact }).format(source);
    expect(parse(compact).id).toBe(1);
    expect(compact).toContain('// rationale');
  });

  // @TestID: VAL-SCHEMA-101 (F-012-04), PRS-COMPLEX-005, SER-COMPLEX-004
  test.each([' ', '\n'])('applies embedded schema separated by %j', separator => {
    const schema = '#! {(ldl)' + separator + '/id = string(required)' + separator + '}';
    const input = '{(ldl) id = 1}\n' + schema;
    const parser = new TonParser();
    const doc = parser.parse(input);
    expect(doc.schemas?.getSchema('ldl')?.properties?.['/id'].required).toBe(true);
    for (const candidate of [doc, parser.parse(stringify(doc)), parser.parse(stringify(parse(input)))]) {
      expect(new TonValidator().validate(candidate).errors).toMatchObject([{ path: '/id', rule: 'type' }]);
      expect(new TonValidator(candidate.schemas).validate(candidate).valid).toBe(false);
    }
    expect(new TonValidator().validate(parser.parse('{(ldl)}\n' + schema)).errors)
      .toMatchObject([{ path: '/id', rule: 'required' }]);
    expect(new TonValidator().validate(parser.parse('{(ldl) id = "tie"}\n' + schema)).valid).toBe(true);
    expect(() => new TonParser({ validate: true }).parse(input)).toThrow(/id/);
  });

  // @TestID: PRS-ERROR-101 (F-012-06)
  test.each(['#!', '#! { /id = }', '#! { /id = string(required }',
    '#! { /id = string(unknown) }', '#! { /id = string } trailing', '{}', '/* missing',
    '#! {(ldl) id = string(required)}', '#! {(ldl) /id = string(1)}', '#! enum(State) [1]'
  ])('rejects malformed or trailing content %s', trailing => {
    expect(() => parse('{id = 1}\n' + trailing)).toThrow(TonParseError);
  });

  // @TestID: PRS-KEY-101 (F-012-07), NUM-EDGE-001
  test('literal property names round-trip as own data fields', () => {
    const source = '{"__proto__": {"x": 1}, "id:name": 2, "001": 3, "1": 4}';
    const expected = JSON.parse(source);
    const parsed = parse(source);
    expect(Object.getPrototypeOf(parsed)).toBe(Object.prototype);
    expect(Object.keys(parsed)).toEqual(Object.keys(expected));
    expect(parse(stringify(parsed))).toStrictEqual(expected);
    expect(parse('{00=1, 0=2, 001=3}')).toEqual({ '00': 1, '0': 2, '001': 3 });
    expect(new TonValidator({ '/constructor': { required: true } }).validate({}).valid).toBe(false);
  });
});

describe('parser and validator boundaries', () => {
  // @TestID: PRS-BASIC-013, PRS-BASIC-009, PRS-BASIC-010
  test('recognizes signed base-prefixed numbers and integer exponents', () => {
    const numbers = [1e-7, 1e21, -255, -3];
    expect(parse('[1e-7, 1E+21, -0xff, -0b11]')).toEqual(numbers);
    expect(parse(stringify(numbers))).toEqual(numbers);
  });

  // @TestID: EDG-ERROR-012, EDG-ERROR-013, EDG-ERROR-014, EDG-ERROR-015
  test.each([['0x', /Invalid hex/], ['0xGHIJ', /Invalid hex/], ['0b', /Invalid binary/],
    ['0b123', /Invalid binary/], ['123abc', /Invalid number/], ['"\\u12GH"', /Invalid unicode/]
  ] as const)('rejects malformed literal %s', (input, message) => {
    expect(() => parse('{value = ' + input + '}')).toThrow(message);
  });

  // @TestID: INT-SECURITY-002
  test('enforces parser options and resets depth after failure', () => {
    const parser = new TonParser({ maxDepth: 2, allowTrailingCommas: false, allowComments: false });
    for (const input of ['{a = [{b=1}]}', '{{{}}}', '{id=1,}', '[1,]', '{} // comment']) {
      expect(() => parser.parse(input)).toThrow(TonParseError);
    }
    expect(parser.parse('{a=[1]}').toJSON()).toEqual({ a: [1] });
  });

  // @TestID: VAL-NESTED-001, VAL-COMPLEX-001, VAL-BASIC-004
  test('checks typed, nested and unnamed paths in document models', () => {
    const parser = new TonParser();
    const doc = parser.parse('{(user) details={age=-2, city="Long"}}\n' +
      '#! {(user) /details/age = int(required,min(0)), /details/city = string(maxLength(3))}');
    expect(doc.getValue('/details/age')).toBe(-2);
    expect(new TonValidator().validate(doc).errors.map(e => e.rule)).toEqual(['min', 'maxLength']);
    const plain = parser.parse('{value=3.2} #! { /value = int(required) }');
    expect(new TonValidator().validate(plain).valid).toBe(false);
    expect(stringify(plain)).toContain('#! { /value = int(required) }');
  });

  // @TestID: INT-ERROR-003
  test('reports cycles while allowing the same object in sibling branches', () => {
    const item: Record<string, unknown> = { id: 1 };
    expect(parse(stringify([item, item]))).toEqual([item, item]);
    item.child = item;
    expect(() => stringify(item)).toThrow(/circular/i);
  });
});
