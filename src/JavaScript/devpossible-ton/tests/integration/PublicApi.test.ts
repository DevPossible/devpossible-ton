import {
  parse, stringify, TonArray, TonDocument, TonEnum, TonEnumSet, TonFormatter, TonParser,
  TonSerializer, TonSerializeOptions, TonValue, TonValueType, TonValidator, SchemaRules,
  TonSchemaCollection, TonSchemaDefinition, TonEnumDefinition, TonPropertySchema,
  TonValidationRule, ValidationRuleType
} from '../../src';

describe('model and validation API', () => {
  // @TestID: VAL-BASIC-005, VAL-BASIC-006
  test('round-trips enum and set values and validates their declarations', () => {
    const state = new TonEnum('active');
    const roles = TonEnumSet.from(['admin', 'reader']);
    expect(state.getValues()).toEqual(['active']);
    expect(state.contains('active')).toBe(true);
    expect(state.isSet()).toBe(false);
    expect(roles.getValues()).toEqual(['admin', 'reader']);
    expect(roles.contains('guest')).toBe(false);
    expect(roles.isSet()).toBe(true);
    expect(roles.toJSON()).toEqual(roles.getValue());
    expect(state.toString()).toBe('|active|');
    expect(roles.toString()).toBe('|admin|reader|');
    const schema = '\n#! enum(State) [active, inactive]\n#! enumSet(Roles) [admin, reader]\n' +
      '#! { /state = enum:State(required), /roles = enumSet:Roles(required) }';
    const source = stringify({ state, roles }) + schema;
    const parser = new TonParser();
    const validator = new TonValidator();
    expect(validator.validate(parser.parse(source)).valid).toBe(true);
    const invalid = parser.parse(source.replace('|reader|', '|guest|'));
    expect(validator.validate(invalid).errors).toMatchObject([{ path: '/roles[1]', rule: 'enum' }]);
    expect(validator.validate(parser.parse(source.replace('enum:State', 'enum:Other'))).valid).toBe(false);
  });

  // @TestID: INT-MAPPING-003, PRS-BASIC-004
  test('traverses model and primitive array roots without coercing malformed indexes', () => {
    const doc = new TonParser().parse('[{ child = [1] }, 2]');
    expect(doc.isArray()).toBe(true);
    expect(doc.asObject()).toBeUndefined();
    expect(doc.asValue()).toBeUndefined();
    expect(() => doc.rootObject).toThrow(/not a TonObject/);
    expect(doc.getValue('/0/child/0')).toBe(1);
    expect(doc.getValue('/1')).toBe(2);
    for (const path of ['/1x', '/2', '/-1', '/1/child']) expect(doc.getValue(path)).toBeNull();
    const array = doc.asArray()!;
    array.set(1, 7);
    expect(array.toJSON()[1]).toBe(7);
    const value = TonValue.from(array);
    expect(value.type).toBe(TonValueType.Array);
    expect(value.getArrayCount()).toBe(2);
    expect(value.toArray()).toEqual(array.items);
    expect(value.isEmpty()).toBe(false);
    expect(value.getArrayElement(1)?.getValue()).toBe(7);
    expect(value.getArrayElement(8)).toBeNull();
    expect(TonValue.from(new TonArray()).isEmpty()).toBe(true);
    expect(TonDocument.fromObject([1, 2]).getRoot()).toEqual([1, 2]);
    expect(TonDocument.fromObject(null).isValue()).toBe(true);
    expect(TonDocument.fromObject('value').asValue()?.valueOf()).toBe('value');
  });

  // @TestID: VAL-COMPLEX-001, VAL-COMPLEX-002
  test('applies path defaults, validates array indexes and reads only own data', () => {
    const schema = {
      '/settings/ui/theme': { default: 'light', type: 'string' },
      '/ports[1]': { type: 'integer', minimum: 1 },
      '/missing[0]': { type: 'number' }
    };
    const validator = new TonValidator(schema);
    const doc = new TonParser().parse('{ports=[10,0]}');
    expect(validator.validate(doc).errors).toMatchObject([{ path: '/ports[1]', rule: 'min' }]);
    expect(doc.getValue('/settings/ui/theme')).toBe('light');
    const value = { ports: [3, 5] };
    expect(validator.validate(value).valid).toBe(true);
    expect(value).toMatchObject({ settings: { ui: { theme: 'light' } } });
    const name = new TonValidator({ '/__proto__/label': { default: 'literal' } });
    const dest = {};
    expect(name.validate(dest).valid).toBe(true);
    expect(Object.keys(dest)).toEqual(['__proto__']);
    expect(Object.getPrototypeOf(dest)).toBe(Object.prototype);
  });

  // @TestID: VAL-FORMAT-001, VAL-FORMAT-002, VAL-FORMAT-003, VAL-FORMAT-004, VAL-ERROR-001
  test('validates built-in schema rules and returns every failed path', () => {
    const rule = SchemaRules.object({
      id: SchemaRules.uuid(), email: SchemaRules.required(SchemaRules.email()),
      website: SchemaRules.optional(SchemaRules.url()), created: SchemaRules.date(),
      active: SchemaRules.boolean(), label: SchemaRules.string(),
      items: SchemaRules.array(SchemaRules.number(), { maxItems: 2 })
    });
    const valid = {
      id: '550e8400-e29b-41d4-a716-446655440000', email: 'a@example.org',
      created: '2024-01-15T10:30:00Z', label: 'test', active: true, items: [1, 2]
    };
    const validator = new TonValidator();
    expect(validator.validate(valid, rule).valid).toBe(true);
    expect(validator.validate({
      ...valid, id: 'no', email: 'no', website: 'no', created: 'no', items: [1, 2, 3]
    }, rule).errors.map(e => e.path)).toEqual(['id', 'email', 'website', 'created', 'items']);
    expect(validator.validate({}, { type: 'object', required: ['constructor'] }).valid).toBe(false);
  });

  // @TestID: VAL-BASIC-008, VAL-BASIC-009, VAL-COMPLEX-003
  test('keeps collection rules isolated and checks indexed scalar ranges', () => {
    const schemas = new TonSchemaCollection();
    schemas.addEnum(TonEnumDefinition.from({ name: 'state', values: ['a', 'b'] }));
    const definition = new TonSchemaDefinition('user');
    const name = new TonPropertySchema('/name', 'string');
    name.addValidation(new TonValidationRule(ValidationRuleType.Required));
    name.addValidation(new TonValidationRule(ValidationRuleType.MinLength, 3));
    name.addValidation(new TonValidationRule(ValidationRuleType.MaxLength, 8));
    definition.addProperty('/name', name);
    schemas.addSchema(definition);
    expect(schemas.getAllSchemas().user).toBe(definition);
    const parser = new TonParser();
    const validator = new TonValidator(schemas);
    expect(validator.validate(parser.parse('{(user)}')).valid).toBe(false);
    expect(validator.validate(parser.parse('{(user) name="a"}')).valid).toBe(false);
    expect(validator.validate(parser.parse('{(user) name="alex"}')).valid).toBe(true);
    expect(schemas.removeSchema('user')).toBe(true);
    expect(schemas.hasSchema('user')).toBe(false);
    const doc = parser.parse('{scores=[5,12,12], flag=true}\n' +
      '#! { /scores=array:float(range(1,10), unique, minCount(1), maxCount(2)), /flag=bool(required) }');
    expect(new TonValidator().validate(doc).errors.map(e => e.rule)).toEqual(['max', 'max', 'unique', 'maxCount']);
  });

  // @TestID: PRS-COMPLEX-004, SER-COMPLEX-003
  test('formats headers without discarding properties or consuming the opening of an array', () => {
    const source = "#@ tonVersion = '1.0', @schema = 'sample'\n{ id=1 }";
    const formatted = TonFormatter.pretty(source);
    expect(formatted).toContain("#@ tonVersion = '1.0', @schema = 'sample'");
    const formatter = new TonFormatter();
    expect(formatter.validate(source, formatted)).toBe(true);
    expect(formatter.validate(source, '{}')).toBe(false);
    expect(formatter.validate(source, '{')).toBe(false);
    expect(parse(TonFormatter.pretty('[1,2]'))).toEqual([1, 2]);
    expect(parse(TonFormatter.compact(source))).toEqual({ id: 1 });
    const doc = new TonParser().parse(source);
    expect(doc.isObject()).toBe(true);
    expect(doc.rootObject.keys()).toEqual(['id']);
    expect(doc.rootObject.values()[0].toNumber()).toBe(1);
    expect(doc.rootObject.entries()[0][0]).toBe('id');
    expect(TonSerializer.stringify(doc, TonSerializeOptions.Optimized)).toContain('id = 1');
    expect(parse(TonSerializer.compact(doc))).toEqual(parse(TonSerializer.pretty(doc)));
  });

  // @TestID: SER-COMPLEX-002, SER-COMPLEX-005, SER-VALID-001
  test.each(['\nindented\n', '  padded\n  lines', 'a\n"""b', 'a\n"b"', '\b\f\r\n', '{550e8400-e29b-41d4-a716-446655440000}'])(
    'round-trips edge string %j', value => {
      expect(parse(stringify({ value }))).toEqual({ value });
    }
  );
});
