import {
  TonNode, TonParseError, TonParser, TonRange, TonSchemaCollection, TonSyntaxTree, TonValidator
} from '@devpossible/ton';
import { Model, objectsOf, schemaReference } from './model';

export interface Problem extends TonRange {
  message: string;
  severity: 'error' | 'warning';
  code: 'syntax' | 'schema' | 'schema-file' | 'duplicate';
}

export interface DiagnosticsOptions {
  /** Set when the header names a schema file that could not be read. */
  schemaError?: string;
}

/**
 * Syntax errors first; schema validation only runs on a document that parses, with the
 * library's own validator so the editor and the runtime libraries agree.
 */
export function diagnose(model: Model, options: DiagnosticsOptions = {}): Problem[] {
  const { tree } = model;
  if (!tree.text.trim()) return [];
  const problems: Problem[] = tree.errors.map(error => (
    { start: error.start, end: error.end, message: error.message, severity: 'error', code: 'syntax' }
  ));
  const reference = schemaReference(tree);
  const fileProblem = (message: string) => problems.push({
    ...(reference?.range ?? { start: 0, end: 1 }), message, severity: 'warning', code: 'schema-file'
  });
  if (options.schemaError) fileProblem(options.schemaError);

  for (const object of objectsOf(tree.root)) {
    const seen = new Set<string>();
    for (const property of object.properties) {
      if (seen.has(property.name)) {
        problems.push({
          start: property.nameToken.start, end: property.nameToken.end, severity: 'warning', code: 'duplicate',
          message: `Duplicate property '${property.name}': only the last value is kept`
        });
      }
      seen.add(property.name);
    }
  }
  // A declarations-only file is a schema file, not a broken document.
  if (tree.errors.length || !tree.root) return problems;

  let document;
  try {
    document = new TonParser().parse(tree.text);
  } catch (error) {
    if (!(error instanceof TonParseError)) throw error;
    const start = offsetAt(tree.text, error.line, error.column);
    const token = tree.tokens.find(item => item.end > start) ?? tree.tokens[tree.tokens.length - 1];
    problems.push({
      start: Math.min(start, token.start), end: Math.max(token.end, start + 1), severity: 'error', code: 'syntax',
      message: error.message.replace(/^Parse error at line \d+, column \d+: /, '')
    });
    return problems;
  }

  const collection = new TonSchemaCollection();
  if (model.external) {
    const loaded = loadSchemas(model.external.tree);
    if (typeof loaded === 'string') fileProblem(`Schema file has errors: ${loaded}`);
    else merge(collection, loaded);
  }
  if (document.schemas) merge(collection, document.schemas);

  for (const error of new TonValidator().validate(document, collection).errors) {
    problems.push({ ...locate(tree, error.path), message: error.message, severity: 'error', code: 'schema' });
  }
  return problems;
}

/** A schema file may hold only declarations, which TonParser needs a value in front of. */
function loadSchemas(tree: TonSyntaxTree): TonSchemaCollection | string {
  try {
    const text = tree.root ? tree.text : `{}\n${tree.text}`;
    return new TonParser().parse(text).schemas ?? new TonSchemaCollection();
  } catch (error) {
    if (!(error instanceof TonParseError)) throw error;
    return error.message;
  }
}

function merge(target: TonSchemaCollection, source: TonSchemaCollection): void {
  for (const [name, schema] of Object.entries(source.getAllSchemas())) target.addSchema(name, schema);
  source.getAllEnums().forEach(declared => target.addEnum(declared));
}

/** The range for a validator path such as "/a/b[0]": the value, or the object that lacks it. */
function locate(tree: TonSyntaxTree, path: string): TonRange {
  let node: TonNode = tree.root!;
  let label: TonRange | undefined;
  for (const part of path.split(/[/.[\]]+/).filter(Boolean)) {
    let next: TonNode | undefined;
    if (node.kind === 'array') {
      next = node.items[Number(part)];
      label = undefined;
    } else if (node.kind === 'object') {
      const property = [...node.properties].reverse().find(item => item.name === part);
      next = property?.value;
      if (property) label = property.nameToken;
    }
    if (!next) break;
    node = next;
  }
  if (node.kind === 'scalar') return { start: node.start, end: node.end };
  if (label) return { start: label.start, end: label.end };
  const open = node.kind === 'object' && node.classToken ? node.classToken : { start: node.start, end: node.start + 1 };
  return { start: open.start, end: open.end };
}

export function offsetAt(text: string, line: number, column: number): number {
  let offset = 0;
  for (let current = 1; current < line; current++) {
    const next = text.indexOf('\n', offset);
    if (next < 0) break;
    offset = next + 1;
  }
  return Math.min(offset + column - 1, text.length);
}
