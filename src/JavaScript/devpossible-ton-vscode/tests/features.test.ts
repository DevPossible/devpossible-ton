import { readFileSync } from 'fs';
import { join } from 'path';
import { buildModel } from '../src/core/model';
import { diagnose } from '../src/core/diagnostics';
import { complete } from '../src/core/completion';
import { definition, foldingRanges, hover, outline, references, rename } from '../src/core/navigation';
import { semanticSpans } from '../src/core/semantic';
import { jsonToTon, tonToJson } from '../src/core/convert';

/** Splits "a = |x" style input into the text and the cursor offset marked by "§". */
function at(marked: string): [string, number] {
  const offset = marked.indexOf('§');
  expect(offset).toBeGreaterThanOrEqual(0);
  return [marked.slice(0, offset) + marked.slice(offset + 1), offset];
}

const schema = [
  '#! {(user)',
  '    /name = string(required, maxLength(10)),',
  '    /age = int(min(0)),',
  '    /active = boolean,',
  '    /role = enum:role(required),',
  '    /grants = enumSet:grant,',
  '    /contact/email = string(required),',
  '    /pets/*/name = string',
  '}',
  '#! {(cert)',
  '    /title = string(required)',
  '}',
  '#! enum(role) [dev, lead]',
  '#! enumSet(grant) [read, write]'
].join('\n');

const valid = [
  "{(user)",
  "    name = 'Ada',",
  "    age = 36,",
  "    role = |dev|,",
  "    grants = |read|write|,",
  "    contact = { email = 'ada@example.com' }",
  "}"
].join('\n');

const document = `${valid}\n${schema}`;

function problems(text: string, external?: string) {
  const model = buildModel(text, external === undefined ? undefined : { uri: 'file:///schema.ton', text: external });
  return diagnose(model).map(problem => ({ ...problem, at: text.slice(problem.start, problem.end) }));
}

describe('diagnostics', () => {
  test('a valid document has none', () => {
    expect(problems(document)).toEqual([]);
  });

  test('an empty document and a declarations-only schema file have none', () => {
    expect(problems('')).toEqual([]);
    expect(problems(schema)).toEqual([]);
  });

  test('reports every syntax error', () => {
    expect(problems('{ a = , b = nope }').map(problem => problem.code)).toEqual(['syntax', 'syntax']);
  });

  test('reports errors only the parser knows about, such as an unknown constraint', () => {
    const [problem] = problems('{ a = 1 }\n#! { /a = int(positive) }');
    expect(problem).toMatchObject({ code: 'syntax', at: 'positive', message: 'Unsupported schema constraint: positive' });
  });

  test('puts schema errors on the offending value', () => {
    const text = document.replace("'Ada'", "'Ada Lovelace'").replace('age = 36', 'age = -1').replace('|dev|', '|boss|');
    expect(problems(text).map(problem => problem.at)).toEqual(["'Ada Lovelace'", '-1', '|boss|']);
  });

  test('puts a missing property on the object that lacks it', () => {
    const top = problems(document.replace("    name = 'Ada',\n", ''));
    expect(top).toHaveLength(1);
    expect(top[0]).toMatchObject({ code: 'schema', at: 'user' });
    const nested = problems(document.replace("email = 'ada@example.com'", ''));
    expect(nested[0]).toMatchObject({ code: 'schema', at: 'contact' });
  });

  test('validates against an external schema file', () => {
    const text = "#@ @schemaFile = 'schema.ton'\n{(user) name = 'Ada', role = |boss|, contact = { email = 'a' } }";
    expect(problems(text, schema).map(problem => problem.at)).toEqual(['|boss|']);
  });

  test('lets an inline declaration override the schema file', () => {
    const text = '{(user) age = -1 }\n#! {(user) /age = int }';
    expect(problems(text, schema)).toEqual([]);
  });

  test('reports a broken schema file on the header', () => {
    const [problem] = problems("#@ @schemaFile = 's.ton'\n{ a = 1 }", '#! {(x) /a = }');
    expect(problem).toMatchObject({ code: 'schema-file', severity: 'warning', at: "'s.ton'" });
  });

  test('warns about a duplicate property', () => {
    expect(problems('{ a = 1, a = 2 }')[0]).toMatchObject({ code: 'duplicate', severity: 'warning', at: 'a' });
  });
});

describe('completion', () => {
  const labels = (marked: string, external = schema) => {
    const [text, offset] = at(marked);
    return complete(buildModel(text, { uri: 'file:///schema.ton', text: external }), offset).map(item => item.label);
  };

  test('offers the schema properties that are not there yet', () => {
    expect(labels("{(user) name = 'Ada',\n §\n}"))
      .toEqual(['age', 'active', 'role', 'grants', 'contact', 'pets']);
  });

  test('works in an unfinished document and on a partial word', () => {
    expect(labels('{(user) a§')).toContain('age');
  });

  test('offers nested paths, wildcard paths and nested classes', () => {
    expect(labels('{(user) contact = { § } }')).toEqual(['email']);
    expect(labels('{(user) pets = [ { § } ] }')).toEqual(['name']);
    expect(labels('{(user) certs = [ {(cert) § } ] }')).toEqual(['title']);
  });

  test('offers enum values, with the pipes it still needs', () => {
    const insert = (marked: string) => {
      const [text, offset] = at(marked);
      return complete(buildModel(`${text}\n${schema}`), offset).map(item => item.insert);
    };
    expect(insert('{(user) role = § }')).toEqual(['|dev|', '|lead|']);
    expect(insert('{(user) role = |§ }')).toEqual(['dev|', 'lead|']);
    expect(insert('{(user) grants = |read|§ }')).toEqual(['write|']);
    expect(insert('{(user) role = |dev|§ }')).toEqual([]);
  });

  test('offers booleans and class names', () => {
    expect(labels('{(user) active = §')).toEqual(['true', 'false']);
    expect(labels('{(§')).toEqual(['user', 'cert']);
  });

  test('offers types, enum names and constraints in a schema', () => {
    expect(labels('{}\n#! {(x) /a = §')).toContain('enumSet');
    expect(labels('{}\n#! {(x) /a = enum:§')).toEqual(['role', 'grant']);
    expect(labels('{}\n#! {(x) /a = string(§')).toContain('maxLength');
    expect(labels('{}\n#! {(x) /a = string(required, §')).toContain('minLength');
  });

  test('offers header properties and nothing inside strings or comments', () => {
    expect(labels('#@ §\n{}')).toEqual(['tonVersion', '@schemaFile']);
    expect(labels("{(user) name = 'A§' }")).toEqual([]);
    expect(labels('{(user) // §\n}')).toEqual([]);
  });
});

describe('navigation', () => {
  const model = buildModel(document);
  const textAt = (range: { start: number; end: number }) => document.slice(range.start, range.end);
  const offsetOf = (fragment: string, skip = 0) => {
    const offset = document.indexOf(fragment);
    expect(offset).toBeGreaterThanOrEqual(0);
    return offset + skip;
  };

  test('goes from data to the schema declaration', () => {
    const [property] = definition(model, offsetOf("name = 'Ada'"));
    expect(property.start).toBe(offsetOf('/name', 1));
    const [value] = definition(model, offsetOf('|dev|', 1));
    expect(value.start).toBe(offsetOf('[dev', 1));
    const [kind] = definition(model, offsetOf('enum:role', 5));
    expect(kind.start).toBe(offsetOf('enum(role)', 5));
  });

  test('finds every use of a nested property', () => {
    expect(references(model, offsetOf("email = 'ada")).map(textAt)).toEqual(['email', 'email']);
  });

  test('renames an enum value in data and declarations', () => {
    const edits = rename(model, offsetOf('[dev', 1), 'engineer');
    expect(edits.map(textAt)).toEqual(['dev', 'dev']);
  });

  test('renames a class in data and schema', () => {
    expect(rename(model, offsetOf('(user)', 1), 'person').map(textAt)).toEqual(['user', 'user']);
  });

  test('renames a property across array items without touching its namesakes', () => {
    const text = "{(a) name = 'x', items = [ {(b) name = 'y' }, {(b) name = 'z' } ] }";
    const edits = rename(buildModel(text), text.indexOf("name = 'y'"), 'label');
    expect(edits.map(edit => edit.start)).toEqual([text.indexOf("name = 'y'"), text.indexOf("name = 'z'")]);
  });

  test('refuses a name that comes from the schema file, and invalid names', () => {
    const external = buildModel("{(user) name = 'a' }", { uri: 'file:///s.ton', text: schema });
    expect(() => rename(external, 8, 'title')).toThrow('schema file');
    expect(() => rename(model, offsetOf("name = 'Ada'"), 'a b')).toThrow('not a valid name');
  });

  test('describes properties, classes, enums and constraints on hover', () => {
    expect(hover(model, offsetOf("name = 'Ada'"))?.markdown).toContain('/name = string(required, maxLength(10))');
    expect(hover(model, offsetOf('(user)', 1))?.markdown).toContain('#! {(user)');
    expect(hover(model, offsetOf('|dev|', 1))?.markdown).toContain('dev, lead');
    expect(hover(model, offsetOf('maxLength'))?.markdown).toContain('Most characters');
  });

  test('outlines data, schemas and enums', () => {
    const items = outline(model);
    expect(items.map(item => item.name)).toEqual(['(user)', '#! (user)', '#! (cert)', 'role', 'grant']);
    expect(items[0].children.map(item => item.name)).toEqual(['name', 'age', 'role', 'grants', 'contact']);
    expect(items[0].children[4].children.map(item => item.name)).toEqual(['email']);
  });

  test('folds containers and marks semantic tokens without overlaps', () => {
    expect(foldingRanges(model).length).toBeGreaterThan(3);
    const spans = semanticSpans(model);
    expect(spans.some(span => span.type === 'enumMember' && textAt(span) === 'write')).toBe(true);
    spans.slice(1).forEach((span, index) => expect(span.start).toBeGreaterThanOrEqual(spans[index].end));
  });

  test('survives a broken document', () => {
    const broken = buildModel('{(user) name = , role = |\n#! {(user) /');
    expect(() => [diagnose(broken), outline(broken), semanticSpans(broken), foldingRanges(broken)]).not.toThrow();
    for (let offset = 0; offset <= broken.tree.text.length; offset++) {
      expect(() => [complete(broken, offset), hover(broken, offset), definition(broken, offset)]).not.toThrow();
    }
  });
});

describe('conversion', () => {
  test('round-trips JSON', () => {
    const data = { name: 'Ada', tags: ['a', 'b'], nested: { n: 1.5, ok: true, none: null } };
    expect(JSON.parse(tonToJson(jsonToTon(JSON.stringify(data))))).toEqual(data);
  });

  test('rejects input that is not valid', () => {
    expect(() => tonToJson('{ a = ')).toThrow();
    expect(() => jsonToTon('{')).toThrow();
  });
});

describe('sample files', () => {
  const samples = join(__dirname, '../../../CSharp/DevPossible.Ton.Samples/SampleData');

  test.each(['config.ton', 'multi-line-strings.ton', 'schema.ton', 'simple.ton', 'types.ton', 'users.ton'])(
    '%s opens without problems', name => {
      expect(diagnose(buildModel(readFileSync(join(samples, name), 'utf8')))).toEqual([]);
    });
});
