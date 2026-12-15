/**
 * A view of a TON document that the language features share: every named thing,
 * where it occurs, and which schema declaration it binds to. No editor APIs here.
 */

import {
  parseSyntax, SpannedToken, TonEnumNode, TonNode, TonObjectNode, TonPropertyNode, TonRange,
  TonSchemaNode, TonSchemaPathNode, TonSyntaxTree, TokenType
} from '@devpossible/ton';

export interface SchemaSource {
  /** Where an external schema file lives. */
  uri: string;
  text: string;
}

export interface Declared<T> {
  node: T;
  /** Absent for a declaration in the document itself. */
  uri?: string;
  text: string;
}

export interface Model {
  tree: TonSyntaxTree;
  external?: { uri: string; tree: TonSyntaxTree };
  /** Inline declarations come first and win over external ones of the same name. */
  schemas: Declared<TonSchemaNode>[];
  enums: Declared<TonEnumNode>[];
}

export function buildModel(text: string, source?: SchemaSource): Model {
  const tree = parseSyntax(text);
  const external = source && { uri: source.uri, tree: parseSyntax(source.text) };
  const schemas: Declared<TonSchemaNode>[] = tree.schemas.map(node => ({ node, text }));
  const enums: Declared<TonEnumNode>[] = tree.enums.map(node => ({ node, text }));
  if (external) {
    for (const node of external.tree.schemas) {
      if (!schemas.some(schema => schema.node.className === node.className)) {
        schemas.push({ node, uri: external.uri, text: external.tree.text });
      }
    }
    for (const node of external.tree.enums) {
      if (!enums.some(declared => declared.node.name === node.name)) {
        enums.push({ node, uri: external.uri, text: external.tree.text });
      }
    }
  }
  return { tree, external, schemas, enums };
}

/** The file the header asks for, as written: `#@ @schemaFile = 'schema.ton'`. */
export function schemaReference(tree: TonSyntaxTree): { path: string; range: TonRange } | undefined {
  const property = tree.header.find(item => item.name.replace(/^@/, '') === 'schemaFile');
  const value = property?.value;
  return value?.kind === 'scalar' && typeof value.value === 'string' && value.value
    ? { path: value.value, range: { start: value.start, end: value.end } } : undefined;
}

export function schemaPathParts(path: string): string[] {
  return path.split('/').filter(part => part !== '');
}

export function findSchema(model: Model, className: string): Declared<TonSchemaNode> | undefined {
  return model.schemas.find(schema => schema.node.className === className);
}

export function findEnum(model: Model, name: string): Declared<TonEnumNode> | undefined {
  return model.enums.find(declared => declared.node.name === name);
}

/**
 * One way a schema can address a place in the data: from a class, by a path of names.
 * "*" stands for an array element.
 */
export interface Address {
  className: string;
  parts: string[];
}

export interface DataProperty {
  property: TonPropertyNode;
  /** From the root object's class first, then from the nearest enclosing classed object. */
  addresses: Address[];
}

export function dataProperties(root: TonNode | undefined): DataProperty[] {
  const found: DataProperty[] = [];
  const visit = (node: TonNode | undefined, addresses: Address[]): void => {
    if (!node) return;
    if (node.kind === 'array') {
      node.items.forEach(item => visit(item, extend(addresses, '*')));
      return;
    }
    if (node.kind !== 'object') return;
    const own = node.className && addresses[addresses.length - 1].parts.length
      ? [addresses[0], { className: node.className, parts: [] }] : addresses;
    for (const property of node.properties) {
      const inner = extend(own, property.name);
      found.push({ property, addresses: inner });
      visit(property.value, inner);
    }
    node.children.forEach(child => visit(child, extend(own, '*')));
  };
  visit(root, [{ className: root?.kind === 'object' ? root.className ?? '' : '', parts: [] }]);
  return found;
}

function extend(addresses: Address[], part: string): Address[] {
  return addresses.map(address => ({ className: address.className, parts: [...address.parts, part] }));
}

export function partsMatch(schema: string[], data: string[]): boolean {
  return schema.length === data.length && schema.every((part, index) => part === '*' || part === data[index]);
}

/** The schema line that governs a data property, root schema first as the validator reads it. */
export function schemaFor(
  model: Model, addresses: Address[]
): { line: TonSchemaPathNode; schema: Declared<TonSchemaNode> } | undefined {
  for (const address of addresses) {
    const schema = findSchema(model, address.className);
    const line = schema?.node.properties.find(item => partsMatch(schemaPathParts(item.path), address.parts));
    if (schema && line) return { line, schema };
  }
  return undefined;
}

export type SymbolKind = 'class' | 'property' | 'enum' | 'enumValue';

export interface Occurrence extends TonRange {
  kind: SymbolKind;
  name: string;
  /** Occurrences that share a key are the same symbol. */
  keys: string[];
  declaration?: boolean;
  /** Set for occurrences in the external schema file. */
  uri?: string;
}

const enumTypes = new Set(['enum', 'enumSet']);

/** Every class, property, enum and enum value name, in the document and its schema file. */
export function occurrences(model: Model): Occurrence[] {
  const result: Occurrence[] = [];
  const add = (kind: SymbolKind, name: string, range: TonRange, keys: string[], extra?: Partial<Occurrence>) =>
    result.push({ kind, name, start: range.start, end: range.end, keys, ...extra });
  const propertyKey = (address: Address) => `property:${JSON.stringify([address.className, address.parts])}`;

  const visitClasses = (node: TonNode | undefined): void => {
    if (!node) return;
    if (node.kind === 'array') node.items.forEach(visitClasses);
    if (node.kind !== 'object') return;
    if (node.classToken) add('class', node.className!, node.classToken, [`class:${node.className}`]);
    node.properties.forEach(property => visitClasses(property.value));
    node.children.forEach(visitClasses);
  };
  visitClasses(model.tree.root);

  for (const { property, addresses } of dataProperties(model.tree.root)) {
    add('property', property.name.replace(/^@/, ''), property.nameToken, addresses.map(propertyKey));
    const bound = schemaFor(model, addresses);
    const value = property.value;
    if (bound && value && enumTypes.has(bound.line.type ?? '') && bound.line.subtype) {
      for (const node of value.kind === 'array' ? value.items : [value]) {
        if (node.kind !== 'scalar') continue;
        for (const member of enumMembers(model.tree.text, node.token)) {
          add('enumValue', member.name, member, [`value:${bound.line.subtype}:${member.name}`]);
        }
      }
    }
  }

  const declarations = (tree: TonSyntaxTree, uri?: string) => {
    for (const schema of tree.schemas) {
      const extra = { declaration: true, uri };
      if (schema.classToken) add('class', schema.className, schema.classToken, [`class:${schema.className}`], extra);
      for (const line of schema.properties) {
        const parts = schemaPathParts(line.path);
        let depth = 0;
        for (const segment of line.segments) {
          depth = parts.indexOf(segment.name, depth) + 1;
          add('property', segment.name, segment.token,
            [propertyKey({ className: schema.className, parts: parts.slice(0, depth) })], extra);
        }
        if (line.subtypeToken && enumTypes.has(line.type ?? '')) {
          add('enum', line.subtype!, line.subtypeToken, [`enum:${line.subtype}`], { uri });
        }
      }
    }
    for (const declared of tree.enums) {
      if (declared.nameToken) {
        add('enum', declared.name, declared.nameToken, [`enum:${declared.name}`], { declaration: true, uri });
      }
      for (const value of declared.values) {
        add('enumValue', value.name, value.token, [`value:${declared.name}:${value.name}`], { declaration: true, uri });
      }
    }
  };
  declarations(model.tree);
  if (model.external) declarations(model.external.tree, model.external.uri);
  return result;
}

/** The names inside an enum or enum set literal such as |read|write|. */
export function enumMembers(text: string, token: SpannedToken): { name: string; start: number; end: number }[] {
  if (token.type !== TokenType.Enum && token.type !== TokenType.EnumSet) return [];
  return [...text.slice(token.start, token.end).matchAll(/\w+/g)].map(match => ({
    name: match[0], start: token.start + match.index!, end: token.start + match.index! + match[0].length
  }));
}

/** The occurrence under the cursor and every occurrence of the same symbol. */
export function symbolAt(model: Model, offset: number): { at: Occurrence; all: Occurrence[] } | undefined {
  const every = occurrences(model);
  const at = every.find(item => !item.uri && item.start <= offset && offset <= item.end);
  if (!at) return undefined;
  const keys = new Set(at.keys);
  let size = 0;
  while (keys.size !== size) {
    size = keys.size;
    for (const item of every) {
      if (item.keys.some(key => keys.has(key))) item.keys.forEach(key => keys.add(key));
    }
  }
  return { at, all: every.filter(item => item.keys.some(key => keys.has(key))) };
}

export function objectsOf(node: TonNode | undefined): TonObjectNode[] {
  if (!node || node.kind === 'scalar') return [];
  if (node.kind === 'array') return node.items.flatMap(objectsOf);
  return [node, ...node.properties.flatMap(property => objectsOf(property.value)), ...node.children.flatMap(objectsOf)];
}
