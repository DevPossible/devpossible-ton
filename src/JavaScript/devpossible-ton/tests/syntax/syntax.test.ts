import { readFileSync, readdirSync } from 'fs';
import { join, resolve } from 'path';
import { formatPreserving, parseSyntax, TonParser } from '../../src';

const repository = resolve(__dirname, '../../../../..');

/** Every TON document the repository carries: sample files and fenced Gherkin examples. */
function corpus(): [string, string][] {
  const documents: [string, string][] = [];
  for (const folder of [
    'src/CSharp/DevPossible.Ton.Samples/SampleData',
    'src/CSharp/DevPossible.Ton/src/Examples'
  ]) {
    for (const name of readdirSync(join(repository, folder)).filter(file => file.endsWith('.ton'))) {
      documents.push([name, readFileSync(join(repository, folder, name), 'utf8')]);
    }
  }
  const features = join(repository, 'test/gherkin');
  for (const name of readdirSync(features).filter(file => file.endsWith('.feature'))) {
    const text = readFileSync(join(features, name), 'utf8').replace(/\r\n/g, '\n');
    let index = 0;
    for (const match of text.matchAll(/^([ \t]*)```[^\n]*\n([\s\S]*?)\n\1```[ \t]*$/gm)) {
      const body = match[2].split('\n').map(line => line.slice(match[1].length)).join('\n');
      documents.push([`${name}#${++index}`, body]);
    }
  }
  return documents;
}

function accepts(text: string): boolean {
  try {
    new TonParser().parse(text);
    return true;
  } catch {
    return false;
  }
}

describe('parseSyntax agrees with TonParser', () => {
  const documents = corpus();

  test('finds a corpus to check', () => {
    expect(documents.filter(([, text]) => accepts(text)).length).toBeGreaterThan(30);
  });

  test('reports no error for any document TonParser accepts', () => {
    const disagreements = documents
      .filter(([, text]) => accepts(text))
      .map(([name, text]) => [name, parseSyntax(text).errors.map(error => error.message)])
      .filter(([, errors]) => errors.length);
    expect(disagreements).toEqual([]);
  });

  test('formats every accepted document without changing its value, and is stable', () => {
    for (const [name, text] of documents.filter(([, text]) => accepts(text))) {
      const formatted = formatPreserving(text);
      expect([name, new TonParser().parse(formatted).toJSON()])
        .toEqual([name, new TonParser().parse(text).toJSON()]);
      expect([name, formatPreserving(formatted)]).toEqual([name, formatted]);
    }
  });
});

describe('parseSyntax recovery', () => {
  const messages = (text: string) => parseSyntax(text).errors.map(error => error.message);

  test('reports each independent error', () => {
    expect(parseSyntax('{ a = , b = 1, c = , d = nope, e = 2 }').errors).toHaveLength(3);
  });

  test('keeps the properties around an error', () => {
    const root = parseSyntax('{ a = 1, b = , c = 3 }').root;
    expect(root?.kind === 'object' && root.properties.map(property => property.name)).toEqual(['a', 'b', 'c']);
  });

  test('reports a missing comma once and reads both properties', () => {
    const tree = parseSyntax('{\n  a = 1\n  b = 2\n}');
    expect(tree.errors.map(error => error.message)).toEqual(['Expected comma or }']);
    expect(tree.root?.kind === 'object' && tree.root.properties).toHaveLength(2);
  });

  test('continues after an unterminated string', () => {
    const tree = parseSyntax('{\n  a = "open,\n  b = 2\n}');
    expect(tree.errors[0].message).toBe('Unterminated string');
    expect(tree.root?.kind === 'object' && tree.root.properties.map(property => property.name)).toContain('b');
  });

  test.each(['', '{', '}', '[', '{a', '{a=', '{a=[1,', '{(', '#!', '#! {(x) /', '#! enum(', '#@', '/*', '"', '{{{{'])(
    'terminates with an error for %j', text => {
      expect(messages(text).length).toBeGreaterThan(0);
    });

  test('limits nesting instead of overflowing the stack', () => {
    expect(messages('['.repeat(5000))).toContain('Maximum depth exceeded');
  });

  test('records schema paths, constraints and enums with their ranges', () => {
    const text = '{(u) a = 1}\n#! {(u) /x/y = array:string(required, minLength(2)), /*/id = int }\n#! enum(role) [dev, lead]';
    const tree = parseSyntax(text);
    expect(tree.errors).toEqual([]);
    expect(tree.schemas[0].properties.map(property => property.path)).toEqual(['/x/y', '/*/id']);
    expect(tree.schemas[0].properties[0].constraints.map(constraint => constraint.name))
      .toEqual(['required', 'minLength']);
    const lead = tree.enums[0].values[1].token;
    expect(text.slice(lead.start, lead.end)).toBe('lead');
  });
});

describe('formatPreserving', () => {
  test('indents and spaces without rewriting tokens or comments', () => {
    const input = [
      '// header', '{(app)', "name='x', // trailing", '/* about port */', 'port=0xFF,',
      'id = &550e8400-e29b-41d4-a716-446655440000,', 'text = """', '      line', '      """', '}', ''
    ].join('\n');
    expect(formatPreserving(input)).toBe([
      '// header', '{(app)', "    name = 'x', // trailing", '    /* about port */', '    port = 0xFF,',
      '    id = &550e8400-e29b-41d4-a716-446655440000,', '    text = """', '      line', '      """', '}', ''
    ].join('\n'));
  });

  test('keeps a short one-line object on one line', () => {
    expect(formatPreserving('{a=1,b=[1,2],c={},d=|x|y|}')).toBe('{ a = 1, b = [1, 2], c = {}, d = |x|y| }\n');
  });

  test('breaks a long one-line object', () => {
    expect(formatPreserving('{ alpha = 1, beta = 2 }', { maxLineLength: 10, indentSize: 2 }))
      .toBe('{\n  alpha = 1,\n  beta = 2\n}\n');
  });

  test('spaces schemas, hints, annotations and instance counts', () => {
    expect(formatPreserving('{(u#3) n:string=$"a",@k = 1}\n#!{(u) /a/b=array:string(required,min(1)),/*/c=int}\n#!enum(r)[a,b]'))
      .toBe('{(u#3) n:string = $"a", @k = 1 }\n#! {(u) /a/b = array:string(required, min(1)), /*/c = int }\n#! enum(r) [a, b]\n');
  });

  test('keeps CRLF line endings and one blank line', () => {
    expect(formatPreserving('{\r\na=1,\r\n\r\n\r\nb=2\r\n}')).toBe('{\r\n    a = 1,\r\n\r\n    b = 2\r\n}\r\n');
  });

  test('leaves a document with syntax errors alone', () => {
    expect(formatPreserving('{ a = ')).toBe('{ a = ');
  });
});
