/**
 * Error-tolerant syntax tree for TON, with a source range on every node.
 * It serves editors and other tooling. TonParser stays the authority on whether a
 * document is valid and what its values are.
 */

import { SpannedToken, TokenType, TonLexer } from '../lexer/TonLexer';

export interface TonRange {
  start: number;
  end: number;
}

export interface TonSyntaxError extends TonRange {
  message: string;
}

export interface TonObjectNode extends TonRange {
  kind: 'object';
  classToken?: SpannedToken;
  className?: string;
  properties: TonPropertyNode[];
  children: TonObjectNode[];
}

export interface TonArrayNode extends TonRange {
  kind: 'array';
  items: TonNode[];
}

export type TonScalarType =
  'string' | 'number' | 'boolean' | 'null' | 'undefined' | 'guid' | 'enum' | 'enumSet';

export interface TonScalarNode extends TonRange {
  kind: 'scalar';
  valueType: TonScalarType;
  value: unknown;
  token: SpannedToken;
}

export type TonNode = TonObjectNode | TonArrayNode | TonScalarNode;

export interface TonPropertyNode extends TonRange {
  name: string;
  nameToken: SpannedToken;
  typeAnnotation?: SpannedToken;
  value?: TonNode;
}

export interface TonSchemaConstraint extends TonRange {
  name: string;
  token: SpannedToken;
}

export interface TonSchemaPathNode extends TonRange {
  /** The path as the validator spells it, such as "/details/name". */
  path: string;
  segments: { name: string; token: SpannedToken }[];
  type?: string;
  typeToken?: SpannedToken;
  subtype?: string;
  subtypeToken?: SpannedToken;
  constraints: TonSchemaConstraint[];
}

export interface TonSchemaNode extends TonRange {
  className: string;
  classToken?: SpannedToken;
  properties: TonSchemaPathNode[];
}

export interface TonEnumNode extends TonRange {
  enumKind: 'enum' | 'enumSet';
  name: string;
  nameToken?: SpannedToken;
  values: { name: string; token: SpannedToken }[];
}

export interface TonSyntaxTree {
  text: string;
  tokens: SpannedToken[];
  comments: TonRange[];
  header: TonPropertyNode[];
  root?: TonNode;
  schemas: TonSchemaNode[];
  enums: TonEnumNode[];
  errors: TonSyntaxError[];
}

const hints = new Set([TokenType.StringHint, TokenType.NumberHint, TokenType.BooleanHint, TokenType.DateHint]);
const scalars: Partial<Record<TokenType, TonScalarType>> = {
  [TokenType.String]: 'string', [TokenType.Number]: 'number', [TokenType.Boolean]: 'boolean',
  [TokenType.Null]: 'null', [TokenType.Undefined]: 'undefined', [TokenType.Guid]: 'guid',
  [TokenType.Enum]: 'enum', [TokenType.EnumSet]: 'enumSet'
};
const nameTokens = new Set([
  TokenType.Identifier, TokenType.ClassName, TokenType.String, TokenType.Number,
  TokenType.Guid, TokenType.Boolean, TokenType.Null, TokenType.Undefined
]);
const maxDepth = 512;

export function parseSyntax(text: string): TonSyntaxTree {
  return new SyntaxParser(text).parse();
}

class SyntaxParser {
  private readonly tokens: SpannedToken[];
  private current = 0;
  private depth = 0;
  private readonly tree: TonSyntaxTree;

  constructor(private readonly text: string) {
    const lexed = new TonLexer(text).tokenizeTolerant();
    this.tokens = lexed.tokens;
    this.tree = {
      text, tokens: lexed.tokens, comments: lexed.comments,
      header: [], schemas: [], enums: [], errors: [...lexed.errors]
    };
  }

  parse(): TonSyntaxTree {
    if (this.is(TokenType.HeaderMarker)) this.parseHeader();
    if (!this.is(TokenType.SchemaMarker) && !this.is(TokenType.EndOfFile)) this.tree.root = this.parseValue();
    // Declarations without a value are a schema file; nothing at all is an error.
    else if (this.is(TokenType.EndOfFile) && !this.tree.errors.length) this.error('Expected a value');

    let extra = false;
    while (!this.is(TokenType.EndOfFile)) {
      if (this.is(TokenType.SchemaMarker)) {
        this.parseDeclaration();
        extra = false;
      } else {
        if (!extra) this.error('Unexpected content after parsing');
        extra = true;
        this.next();
      }
    }
    this.tree.errors.sort((a, b) => a.start - b.start);
    return this.tree;
  }

  private parseHeader(): void {
    this.next();
    while (!this.is(TokenType.EndOfFile) && !this.is(TokenType.LeftBrace) && !this.is(TokenType.LeftBracket)) {
      const at = this.accept(TokenType.AtSign);
      if (!this.isName()) {
        this.error('Expected header property');
        break;
      }
      const property = this.startProperty(at);
      this.tree.header.push(property);
      if (!this.accept(TokenType.Equals) && !this.accept(TokenType.Colon)) {
        this.error('Expected = after header property');
        break;
      }
      property.value = this.parseValue();
      property.end = this.previousEnd();
      if (!this.accept(TokenType.Comma)) break;
    }
  }

  private startProperty(prefix?: SpannedToken): TonPropertyNode {
    const nameToken = this.next();
    const spelled = this.text.slice(nameToken.start, nameToken.end);
    const name = nameToken.type === TokenType.String ? String(nameToken.value) : spelled;
    return {
      name: prefix?.type === TokenType.AtSign ? '@' + name : name,
      nameToken, start: prefix?.start ?? nameToken.start, end: nameToken.end
    };
  }

  private parseValue(): TonNode | undefined {
    const token = this.peek();
    if (hints.has(token.type)) {
      this.next();
      if (hints.has(this.peek().type)) this.error('Repeated type hint');
      const value = this.depth < maxDepth ? this.parseValue() : undefined;
      if (value) value.start = token.start;
      return value;
    }
    if (token.type === TokenType.LeftBrace) return this.parseObject();
    if (token.type === TokenType.LeftBracket) return this.parseArray();
    // Legacy class syntax before the brace: (Name){...} or Name(2){...}
    if (token.type === TokenType.LeftParen || (token.type === TokenType.ClassName &&
        [TokenType.LeftBrace, TokenType.LeftParen].includes(this.peek(1).type))) {
      return this.parseTypedObject();
    }
    const valueType = scalars[token.type];
    if (valueType) {
      this.next();
      return { kind: 'scalar', valueType, value: token.value, token, start: token.start, end: token.end };
    }
    if (token.type === TokenType.Identifier && /^(?!\d).*-/.test(String(token.value))) {
      this.next();
      return { kind: 'scalar', valueType: 'string', value: token.value, token, start: token.start, end: token.end };
    }
    const isWord = token.type === TokenType.Identifier || token.type === TokenType.ClassName;
    this.error(isWord && /^\d/.test(String(token.value)) ? 'Invalid number'
      : isWord ? 'Strings must be quoted' : 'Expected a value');
    if (isWord) this.next();
    return undefined;
  }

  private parseTypedObject(): TonObjectNode | undefined {
    const start = this.peek().start;
    let classToken: SpannedToken | undefined;
    if (this.accept(TokenType.LeftParen)) {
      classToken = this.parseClassName();
    } else {
      classToken = this.next();
      if (this.accept(TokenType.LeftParen)) {
        this.expect(TokenType.Number, 'Expected instance count');
        this.expect(TokenType.RightParen, 'Expected )');
      }
    }
    if (!this.is(TokenType.LeftBrace)) {
      this.error('Expected {');
      return undefined;
    }
    const node = this.parseObject();
    node.start = start;
    node.classToken = classToken;
    node.className = classToken ? String(classToken.value) : undefined;
    return node;
  }

  /** The part after "(" in (name) or (name#count). */
  private parseClassName(): SpannedToken | undefined {
    if (!this.is(TokenType.Identifier) && !this.is(TokenType.ClassName)) {
      this.error('Expected class name');
      this.accept(TokenType.RightParen);
      return undefined;
    }
    const name = this.next();
    if (this.is(TokenType.Identifier) && this.peek().value === '#') {
      this.next();
      this.expect(TokenType.Number, 'Expected instance count');
    }
    this.expect(TokenType.RightParen, 'Expected )');
    return name;
  }

  private parseObject(): TonObjectNode {
    const open = this.next();
    const node: TonObjectNode = { kind: 'object', properties: [], children: [], start: open.start, end: open.end };
    if (++this.depth > maxDepth) {
      this.error('Maximum depth exceeded');
      this.current = this.tokens.length - 1;
      return node;
    }
    if (this.accept(TokenType.LeftParen)) {
      node.classToken = this.parseClassName();
      node.className = node.classToken ? String(node.classToken.value) : undefined;
    }

    while (!this.is(TokenType.RightBrace) && !this.isBoundary()) {
      if (this.is(TokenType.LeftBrace)) {
        node.children.push(this.parseObject());
        this.accept(TokenType.Comma);
        continue;
      }
      const at = this.accept(TokenType.AtSign);
      const slash = this.accept(TokenType.Slash);
      if (!this.isName()) {
        this.error('Expected property name');
        this.recover(TokenType.RightBrace);
        continue;
      }
      const property = this.startProperty(at);
      if (slash && !at) property.start = slash.start;
      node.properties.push(property);

      let separated = false;
      if (this.accept(TokenType.Colon)) {
        separated = true;
        if (this.is(TokenType.Identifier)) {
          property.typeAnnotation = this.next();
          separated = !!(this.accept(TokenType.Colon) || this.accept(TokenType.Equals));
        }
      }
      if (!separated && !this.accept(TokenType.Equals)) {
        this.error('Expected Equals (=) or Colon (:) after property name');
        this.recover(TokenType.RightBrace);
        continue;
      }
      property.value = this.parseValue();
      property.end = Math.max(property.end, this.previousEnd());
      if (!property.value) {
        this.recover(TokenType.RightBrace);
        continue;
      }
      if (!this.accept(TokenType.Comma) && !this.is(TokenType.RightBrace) && !this.is(TokenType.LeftBrace)) {
        // A broken string swallowed the comma, and that is already reported.
        if (!this.tokens[this.current - 1].broken) this.error('Expected comma or }');
        // A name right after a value is usually a missing comma: read it as the next property.
        if (!this.isName()) this.recover(TokenType.RightBrace);
      }
    }
    this.expect(TokenType.RightBrace, 'Expected }');
    node.end = this.previousEnd();
    this.depth--;
    return node;
  }

  private parseArray(): TonArrayNode {
    const open = this.next();
    const node: TonArrayNode = { kind: 'array', items: [], start: open.start, end: open.end };
    if (++this.depth > maxDepth) {
      this.error('Maximum depth exceeded');
      this.current = this.tokens.length - 1;
      return node;
    }
    while (!this.is(TokenType.RightBracket) && !this.isBoundary()) {
      const before = this.current;
      const value = this.parseValue();
      if (value) node.items.push(value);
      if (!value) {
        this.recover(TokenType.RightBracket);
        if (this.current === before) break;
      } else if (!this.accept(TokenType.Comma) && !this.is(TokenType.RightBracket)) {
        this.error('Expected comma or ]');
        if (!scalars[this.peek().type] && !this.is(TokenType.LeftBrace)) this.recover(TokenType.RightBracket);
      }
    }
    this.expect(TokenType.RightBracket, 'Expected ]');
    node.end = this.previousEnd();
    this.depth--;
    return node;
  }

  private parseDeclaration(): void {
    const marker = this.next();
    if (this.is(TokenType.Identifier) && ['enum', 'enumSet'].includes(String(this.peek().value))) {
      this.parseEnum(marker);
    } else if (this.accept(TokenType.LeftBrace)) {
      this.parseSchema(marker);
    } else {
      this.error('Expected schema after #!');
    }
  }

  private parseEnum(marker: SpannedToken): void {
    const node: TonEnumNode = {
      enumKind: this.next().value as 'enum' | 'enumSet', name: '', values: [], start: marker.start, end: marker.end
    };
    this.tree.enums.push(node);
    this.expect(TokenType.LeftParen, 'Expected ( before enum name');
    if (this.isSchemaName()) {
      node.nameToken = this.next();
      node.name = this.spelling(node.nameToken);
    } else {
      this.error('Expected schema name');
    }
    this.expect(TokenType.RightParen, 'Expected ) after enum name');
    this.expect(TokenType.LeftBracket, 'Expected [ before enum values');
    do {
      if (!this.isSchemaName()) {
        this.error('Expected schema name');
        break;
      }
      const token = this.next();
      node.values.push({ name: this.spelling(token), token });
    } while (this.accept(TokenType.Comma));
    this.expect(TokenType.RightBracket, 'Expected ] after enum values');
    node.end = this.previousEnd();
  }

  private parseSchema(marker: SpannedToken): void {
    const node: TonSchemaNode = { className: '', properties: [], start: marker.start, end: marker.end };
    this.tree.schemas.push(node);
    if (this.accept(TokenType.LeftParen)) {
      if (this.isSchemaName()) {
        node.classToken = this.next();
        node.className = this.spelling(node.classToken);
      } else {
        this.error('Expected schema name');
      }
      this.expect(TokenType.RightParen, 'Expected ) after schema class');
    }
    while (!this.is(TokenType.RightBrace) && !this.isBoundary()) {
      const property = this.parseSchemaPath();
      if (!property) {
        this.recover(TokenType.RightBrace);
        continue;
      }
      node.properties.push(property);
      if (!this.accept(TokenType.Comma)) break;
    }
    this.expect(TokenType.RightBrace, 'Expected } after schema');
    node.end = this.previousEnd();
  }

  private parseSchemaPath(): TonSchemaPathNode | undefined {
    const start = this.peek().start;
    const node: TonSchemaPathNode = { path: '', segments: [], constraints: [], start, end: start };
    do {
      while (this.is(TokenType.SchemaWildcard)) node.path += this.next().value;
      if (!this.accept(TokenType.Slash)) {
        this.error('Expected schema path');
        return undefined;
      }
      if (!this.isSchemaName() && !this.is(TokenType.Number)) {
        this.error('Expected schema name');
        return undefined;
      }
      const token = this.next();
      node.path += '/' + this.spelling(token);
      node.segments.push({ name: this.spelling(token), token });
    } while (this.is(TokenType.Slash) || this.is(TokenType.SchemaWildcard));
    node.end = this.previousEnd();
    if (!this.accept(TokenType.Equals)) {
      this.error('Expected = after schema path');
      return undefined;
    }
    if (!this.isSchemaName()) {
      this.error('Expected schema name');
      return undefined;
    }
    node.typeToken = this.next();
    node.type = this.spelling(node.typeToken);
    if (this.accept(TokenType.Colon)) {
      if (this.isSchemaName()) {
        node.subtypeToken = this.next();
        node.subtype = this.spelling(node.subtypeToken);
      } else {
        this.error('Expected schema name');
      }
    }
    if (this.accept(TokenType.LeftParen)) {
      do this.parseConstraint(node);
      while (this.accept(TokenType.Comma));
      this.expect(TokenType.RightParen, 'Expected ) after constraints');
    }
    node.end = this.previousEnd();
    return node;
  }

  private parseConstraint(property: TonSchemaPathNode): void {
    if (!this.is(TokenType.Identifier)) {
      this.error('Expected a schema constraint');
      return;
    }
    const token = this.next();
    if (this.accept(TokenType.LeftParen)) {
      while (!this.is(TokenType.RightParen) && !this.is(TokenType.RightBrace) && !this.isBoundary()) this.next();
      this.expect(TokenType.RightParen, 'Expected ) after constraint value');
    }
    property.constraints.push({ name: String(token.value), token, start: token.start, end: this.previousEnd() });
  }

  /** Skips to the next comma at this level, or stops before the closing token or a declaration. */
  private recover(closing: TokenType): void {
    let nested = 0;
    while (!this.isBoundary()) {
      const type = this.peek().type;
      if (nested === 0 && type === closing) return;
      if (type === TokenType.LeftBrace || type === TokenType.LeftBracket || type === TokenType.LeftParen) nested++;
      if (type === TokenType.RightBrace || type === TokenType.RightBracket || type === TokenType.RightParen) {
        if (nested === 0) {
          this.next();
          return;
        }
        nested--;
      }
      this.next();
      if (nested === 0 && type === TokenType.Comma) return;
    }
  }

  private isBoundary(): boolean {
    return this.is(TokenType.EndOfFile) || this.is(TokenType.SchemaMarker);
  }

  private isName(): boolean {
    return nameTokens.has(this.peek().type);
  }

  private isSchemaName(): boolean {
    return [TokenType.Identifier, TokenType.ClassName, TokenType.String].includes(this.peek().type);
  }

  private spelling(token: SpannedToken): string {
    return token.raw ?? String(token.value);
  }

  private error(message: string): void {
    const token = this.peek();
    const end = token.type === TokenType.EndOfFile ? token.start : token.end;
    const start = token.type === TokenType.EndOfFile ? Math.max(0, this.text.trimEnd().length - 1) : token.start;
    // One report per place: later messages at the same spot are consequences of the first.
    if (!this.tree.errors.some(error => error.start === start)) {
      this.tree.errors.push({ message, start, end: Math.max(end, start + 1) });
    }
  }

  private peek(offset = 0): SpannedToken {
    return this.tokens[Math.min(this.current + offset, this.tokens.length - 1)];
  }

  private next(): SpannedToken {
    const token = this.peek();
    if (this.current < this.tokens.length - 1) this.current++;
    return token;
  }

  private previousEnd(): number {
    return this.current ? this.tokens[this.current - 1].end : 0;
  }

  private is(type: TokenType): boolean {
    return this.peek().type === type;
  }

  private accept(type: TokenType): SpannedToken | undefined {
    return this.is(type) ? this.next() : undefined;
  }

  private expect(type: TokenType, message: string): void {
    if (!this.accept(type)) this.error(message);
  }
}
