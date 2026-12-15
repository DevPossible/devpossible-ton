import { SpannedToken, TokenType } from '@devpossible/ton';
import {
  Address, findEnum, findSchema, Model, objectsOf, partsMatch, schemaFor, schemaPathParts
} from './model';

export interface Suggestion {
  label: string;
  kind: 'property' | 'class' | 'enumValue' | 'enum' | 'type' | 'constraint' | 'value' | 'header';
  /** Snippet syntax. */
  insert: string;
  detail?: string;
  /** How much text before the cursor the insertion replaces. */
  replace: number;
}

export const constraints: Record<string, { insert: string; doc: string }> = {
  required: { insert: 'required', doc: 'The property must be present.' },
  unique: { insert: 'unique', doc: 'Array elements must be distinct.' },
  sorted: { insert: 'sorted', doc: 'Array elements must be in ascending order.' },
  nonEmpty: { insert: 'nonEmpty', doc: 'The array must have at least one element.' },
  min: { insert: 'min($1)', doc: 'Smallest allowed number.' },
  max: { insert: 'max($1)', doc: 'Largest allowed number.' },
  range: { insert: 'range($1, $2)', doc: 'Lowest and highest allowed number.' },
  minLength: { insert: 'minLength($1)', doc: 'Fewest characters in a string, or elements in an array.' },
  maxLength: { insert: 'maxLength($1)', doc: 'Most characters in a string, or elements in an array.' },
  minCount: { insert: 'minCount($1)', doc: 'Fewest array elements.' },
  maxCount: { insert: 'maxCount($1)', doc: 'Most array elements.' }
};

export const types: Record<string, string> = {
  string: 'Quoted text', int: 'Whole number', float: 'Number', number: 'Number', boolean: 'true or false',
  guid: 'GUID', date: 'ISO 8601 date', object: 'Object', array: 'Array: array:itemType',
  enum: 'One value of an enum: enum:name', enumSet: 'Several values of an enum: enumSet:name'
};

interface Frame {
  object: boolean;
  /** Offset of the opening brace, to find the same object in the syntax tree. */
  start: number;
  key: string;
  className?: string;
  state: 'name' | 'value' | 'after';
  property?: string;
}

type Section = 'header' | 'data' | 'schema';

/** Reads the tokens before the cursor, which works however unfinished the rest of the file is. */
function context(model: Model, before: SpannedToken[]) {
  const frames: Frame[] = [];
  let section = 'data' as Section;
  let parens = 0;
  before.forEach((token, index) => {
    const top = frames[frames.length - 1];
    const previous = before[index - 1];
    switch (token.type) {
      case TokenType.HeaderMarker: section = 'header'; return;
      case TokenType.SchemaMarker: section = 'schema'; frames.length = 0; parens = 0; return;
      case TokenType.LeftParen: parens++; return;
      case TokenType.RightParen: parens = Math.max(0, parens - 1); return;
      case TokenType.LeftBrace:
      case TokenType.LeftBracket:
        if (section === 'header') section = 'data';
        frames.push({
          object: token.type === TokenType.LeftBrace, start: token.start, state: 'name',
          key: top?.object && top.state === 'value' ? top.property ?? '*' : '*'
        });
        return;
      case TokenType.RightBrace:
      case TokenType.RightBracket:
        frames.pop();
        if (frames.length) frames[frames.length - 1].state = 'after';
        return;
    }
    if (!top || section !== 'data') return;
    if (parens > 0) {
      if (previous?.type === TokenType.LeftParen) top.className = String(token.value);
      return;
    }
    if (!top.object) return;
    if (token.type === TokenType.Comma) top.state = 'name';
    else if (token.type === TokenType.Equals || token.type === TokenType.Colon) top.state = 'value';
    else if (top.state === 'value') top.state = 'after';
    else if (token.type !== TokenType.AtSign) {
      // A name; after a value without its comma it starts the next property.
      top.property = token.type === TokenType.String ? String(token.value) : model.tree.text.slice(token.start, token.end);
      top.state = 'after';
    }
  });
  return { frames, section, parens };
}

/** Where the innermost container sits, as a schema would address it. */
function addresses(frames: Frame[]): Address[] {
  let result: Address[] = [{ className: frames[0]?.className ?? '', parts: [] }];
  frames.slice(1).forEach(frame => {
    result.forEach(address => address.parts.push(frame.key));
    if (frame.className) result = [result[0], { className: frame.className, parts: [] }];
  });
  return result;
}

type Make = (label: string, kind: Suggestion['kind'], insert?: string, detail?: string) => Suggestion;

export function complete(model: Model, offset: number): Suggestion[] {
  const { text, tokens, comments } = model.tree;
  if (comments.some(comment => comment.start < offset && offset <= comment.end &&
      (offset < comment.end || text.startsWith('//', comment.start)))) return [];
  const prefix = /\w*$/.exec(text.slice(0, offset))![0];
  const boundary = offset - prefix.length;
  if (tokens.some(token => token.type === TokenType.String && token.start < boundary && boundary < token.end)) return [];

  const before = tokens.filter(token => token.end <= boundary && token.type !== TokenType.EndOfFile);
  // "|" or "|read|" ending at the cursor is an enum literal that is still being typed.
  const literal = before[before.length - 1];
  const open = (literal?.type === TokenType.Enum || literal?.type === TokenType.EnumSet) &&
    literal.end === boundary && text[boundary - 1] === '|' ? before.pop() : undefined;
  const last = before[before.length - 1];
  const { frames, section, parens } = context(model, before);
  const make: Make = (label, kind, insert = label, detail) =>
    ({ label, kind, insert, detail, replace: prefix.length });

  if (section === 'header') {
    return last?.type === TokenType.Equals ? []
      : [make('tonVersion', 'header', "tonVersion = '1'"), make('@schemaFile', 'header', "@schemaFile = '$1'")];
  }
  if (section === 'schema') return completeSchema(model, before, parens, frames, make);

  if (last?.type === TokenType.LeftParen) {
    const names = new Set([
      ...model.schemas.map(schema => schema.node.className),
      ...objectsOf(model.tree.root).map(object => object.className)
    ].filter((name): name is string => !!name));
    return [...names].map(name => make(name, 'class'));
  }

  const frame = frames[frames.length - 1];
  if (!frame) return [];
  const here = addresses(frames);

  if (frame.object && frame.state === 'name') {
    const node = objectsOf(model.tree.root).find(object => object.start === frame.start);
    const present = new Set(node?.properties.filter(property => property.nameToken.start !== boundary)
      .map(property => property.name));
    const suggestions = new Map<string, Suggestion>();
    for (const address of here) {
      for (const line of findSchema(model, address.className)?.node.properties ?? []) {
        const parts = schemaPathParts(line.path);
        const name = parts[address.parts.length];
        if (!name || name === '*' || present.has(name) || suggestions.has(name)) continue;
        if (!partsMatch(parts.slice(0, address.parts.length), address.parts)) continue;
        const leaf = parts.length === address.parts.length + 1;
        const type = leaf ? line.type ?? '' : 'object';
        const required = leaf && line.constraints.some(constraint => constraint.name === 'required');
        const value = type === 'string' || type === 'date' ? "'$1'" : type === 'object' ? '{ $1 }'
          : type === 'array' ? '[$1]' : type === 'boolean' ? '${1|true,false|}' : '$1';
        suggestions.set(name, make(name, 'property', `${name} = ${value}`, required ? `${type} (required)` : type));
      }
    }
    return [...suggestions.values()];
  }

  if (frame.object ? frame.state !== 'value' : last?.type !== TokenType.LeftBracket && last?.type !== TokenType.Comma) {
    return [];
  }
  // Inside an array the governing line is the array's own.
  const target = frame.object
    ? here.map(address => ({ ...address, parts: [...address.parts, frame.property ?? ''] })) : here;
  const line = schemaFor(model, target)?.line;
  const type = line?.type === 'array' ? line.subtype : line?.type;
  if (line?.subtype && (line.type === 'enum' || line.type === 'enumSet')) {
    // "|" is already typed when the cursor follows one.
    const pipe = text[boundary - 1] === '|';
    // A closed single enum takes nothing more.
    if (open && line.type === 'enum' && open.end - open.start > 1) return [];
    const chosen = new Set(open ? text.slice(open.start, open.end).split('|') : []);
    return findEnum(model, line.subtype)?.node.values.filter(value => !chosen.has(value.name)).map(value =>
      make(value.name, 'enumValue', pipe ? `${value.name}|` : `|${value.name}|`, line.subtype)) ?? [];
  }
  if (type === 'boolean') return ['true', 'false'].map(value => make(value, 'value'));
  if (type === 'guid') return [make('new GUID', 'value', globalThis.crypto.randomUUID())];
  if (type === 'date') return [make('now', 'value', `'${new Date().toISOString()}'`)];
  return line ? [] : ['true', 'false', 'null', 'undefined'].map(value => make(value, 'value'));
}

function completeSchema(
  model: Model, before: SpannedToken[], parens: number, frames: Frame[], make: Make
): Suggestion[] {
  const last = before[before.length - 1];
  const previous = before[before.length - 2];
  if (last.type === TokenType.SchemaMarker) {
    return [
      make('{(class)}', 'type', '{($1)\n\t/$2\n}'), make('enum', 'type', 'enum($1) [$2]'),
      make('enumSet', 'type', 'enumSet($1) [$2]')
    ];
  }
  if (last.type === TokenType.Colon) {
    return previous?.value === 'array'
      ? Object.entries(types).filter(([name]) => name !== 'array').map(([name, doc]) => make(name, 'type', name, doc))
      : model.enums.map(declared => make(declared.node.name, 'enum'));
  }
  if (!frames.length) return [];
  if (last.type === TokenType.Equals) {
    return Object.entries(types).map(([name, doc]) => make(name, 'type', name, doc));
  }
  // parens > 0 inside "type(…)"; the class's own "(" closes before any path.
  if (parens === 1 && (last.type === TokenType.LeftParen || last.type === TokenType.Comma) &&
      previous?.type !== TokenType.LeftBrace) {
    return Object.entries(constraints).map(([name, item]) => make(name, 'constraint', item.insert, item.doc));
  }
  if (last.type === TokenType.Slash) {
    const names = new Set(objectsOf(model.tree.root).flatMap(object => object.properties.map(p => p.name)));
    return [...names].map(name => make(name, 'property'));
  }
  return [];
}
