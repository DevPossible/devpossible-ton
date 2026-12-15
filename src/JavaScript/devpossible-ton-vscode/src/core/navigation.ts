import { TokenType, TonNode, TonRange, TonSchemaNode, TonSchemaPathNode } from '@devpossible/ton';
import { constraints, types } from './completion';
import { dataProperties, findEnum, findSchema, Model, objectsOf, Occurrence, schemaFor, symbolAt } from './model';

export function definition(model: Model, offset: number): Occurrence[] {
  const symbol = symbolAt(model, offset);
  if (!symbol) return [];
  const declarations = symbol.all.filter(item => item.declaration);
  // Inline declarations override the schema file's, so they are the definition.
  const local = declarations.filter(item => !item.uri);
  return local.length ? local : declarations;
}

export function references(model: Model, offset: number): Occurrence[] {
  return symbolAt(model, offset)?.all ?? [];
}

export interface RenameEdit extends TonRange {
  newText: string;
}

export function prepareRename(model: Model, offset: number): Occurrence {
  const symbol = symbolAt(model, offset);
  if (!symbol) throw new Error('Rename works on property, class, enum and enum value names.');
  if (symbol.all.some(item => item.declaration && item.uri)) {
    throw new Error('This name is declared in the schema file. Rename it there.');
  }
  return symbol.at;
}

export function rename(model: Model, offset: number, newName: string): RenameEdit[] {
  const target = prepareRename(model, offset);
  const valid = target.kind === 'property' ? /^\w+$/ : /^[A-Za-z_]\w*$/;
  if (!valid.test(newName)) throw new Error(`'${newName}' is not a valid name: use letters, digits and _.`);
  const text = model.tree.text;
  return symbolAt(model, offset)!.all.filter(item => !item.uri).map(item => {
    const quote = /["'`]/.test(text[item.start]) ? text[item.start] : '';
    return { start: item.start, end: item.end, newText: quote + newName + quote };
  });
}

function describeSchema(node: TonSchemaNode, text: string): string {
  const lines = node.properties.map(line => '    ' + text.slice(line.start, line.end));
  return ['```ton', `#! {(${node.className})`, lines.join(',\n'), '}', '```'].join('\n');
}

function describeLine(line: TonSchemaPathNode, text: string): string {
  return ['```ton', text.slice(line.start, line.end), '```'].join('\n');
}

export function hover(model: Model, offset: number): { range: TonRange; markdown: string } | undefined {
  const symbol = symbolAt(model, offset);
  if (symbol) {
    const { at } = symbol;
    const range = { start: at.start, end: at.end };
    if (at.kind === 'class') {
      const schema = findSchema(model, at.name);
      return { range, markdown: schema ? describeSchema(schema.node, schema.text) : `Class \`${at.name}\` (no schema)` };
    }
    if (at.kind === 'property') {
      const data = dataProperties(model.tree.root).find(item => item.property.nameToken.start === at.start);
      const bound = data && schemaFor(model, data.addresses);
      if (!bound) return undefined;
      const source = bound.schema.uri ? '\n\nFrom the schema file.' : '';
      return { range, markdown: describeLine(bound.line, bound.schema.text) + source };
    }
    const enumName = at.keys[0].split(':')[1];
    const declared = findEnum(model, enumName);
    if (!declared) return undefined;
    const values = declared.node.values.map(value => value.name).join(', ');
    return { range, markdown: `**${declared.node.enumKind} ${enumName}**: ${values}` };
  }

  const token = model.tree.tokens.find(item => item.start <= offset && offset < item.end);
  if (!token) return undefined;
  const range = { start: token.start, end: token.end };
  const hint: Partial<Record<TokenType, string>> = {
    [TokenType.StringHint]: 'string', [TokenType.NumberHint]: 'number',
    [TokenType.BooleanHint]: 'boolean', [TokenType.DateHint]: 'date'
  };
  if (hint[token.type]) return { range, markdown: `Type hint: **${hint[token.type]}**` };
  if (token.type === TokenType.Number && /^-?0[xb]/i.test(model.tree.text.slice(token.start, token.end))) {
    return { range, markdown: `Decimal: \`${token.value}\`` };
  }
  for (const schema of model.tree.schemas) {
    for (const line of schema.properties) {
      const constraint = line.constraints.find(item => item.token.start === token.start);
      if (constraint && constraints[constraint.name]) return { range, markdown: constraints[constraint.name].doc };
      if (line.typeToken?.start === token.start && types[line.type!]) return { range, markdown: types[line.type!] };
    }
  }
  return undefined;
}

export interface OutlineItem extends TonRange {
  name: string;
  detail: string;
  kind: 'object' | 'array' | 'property' | 'schema' | 'enum' | 'enumValue';
  selection: TonRange;
  children: OutlineItem[];
}

export function outline(model: Model): OutlineItem[] {
  const { tree } = model;
  const preview = (range: TonRange) => {
    const value = tree.text.slice(range.start, range.end).split(/\r?\n/)[0];
    return value.length > 40 ? value.slice(0, 39) + '…' : value;
  };
  const leaf = (
    name: string, detail: string, kind: OutlineItem['kind'], range: TonRange, selection: TonRange,
    children: OutlineItem[] = []
  ): OutlineItem => ({
    name: name || '""', detail, kind, start: range.start, end: range.end,
    selection: { start: selection.start, end: selection.end }, children
  });
  const contents = (node: TonNode): OutlineItem[] => {
    if (node.kind === 'scalar') return [];
    if (node.kind === 'array') {
      return node.items.flatMap((item, index) => item.kind === 'scalar' ? [] : [entry(`[${index}]`, item)]);
    }
    return [
      ...node.properties.map(property => property.value
        ? entry(property.name, property.value, property.nameToken, property.start)
        : leaf(property.name, '', 'property', property, property.nameToken)),
      ...node.children.map(child => entry(child.className ? `(${child.className})` : '{}', child))
    ];
  };
  const entry = (name: string, node: TonNode, selection: TonRange = node, start = node.start): OutlineItem =>
    leaf(
      name,
      node.kind === 'object' ? node.className ?? '' : node.kind === 'array' ? `[${node.items.length}]` : preview(node),
      node.kind === 'scalar' ? 'property' : node.kind,
      { start, end: node.end }, selection, contents(node)
    );

  const items: OutlineItem[] = [];
  if (tree.root) {
    const root = tree.root;
    const className = root.kind === 'object' ? root.className : undefined;
    items.push(entry(className ? `(${className})` : root.kind === 'array' ? '[]' : '{}', root));
  }
  for (const schema of tree.schemas) {
    items.push(leaf(`#! (${schema.className})`, 'schema', 'schema', schema, schema.classToken ?? schema,
      schema.properties.map(line => leaf(line.path, line.type ?? '', 'property', line, line))));
  }
  for (const declared of tree.enums) {
    items.push(leaf(declared.name, declared.enumKind, 'enum', declared, declared.nameToken ?? declared,
      declared.values.map(value => leaf(value.name, '', 'enumValue', value.token, value.token))));
  }
  return items.sort((a, b) => a.start - b.start);
}

/** Ranges that can collapse: containers, declarations, block comments and long strings. */
export function foldingRanges(model: Model): (TonRange & { comment?: boolean })[] {
  const { tree } = model;
  const arrays = (node: TonNode | undefined): TonRange[] => {
    if (!node || node.kind === 'scalar') return [];
    if (node.kind === 'array') return [node, ...node.items.flatMap(arrays)];
    return [...node.properties.flatMap(property => arrays(property.value)), ...node.children.flatMap(arrays)];
  };
  return [
    ...objectsOf(tree.root), ...arrays(tree.root), ...tree.schemas, ...tree.enums,
    ...tree.tokens.filter(token => token.type === TokenType.String),
    ...tree.comments.map(comment => ({ ...comment, comment: true }))
  ];
}
