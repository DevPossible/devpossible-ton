/**
 * TonLexer - Tokenizer for TON format
 * Copyright (c) 2024 DevPossible, LLC
 */

import { TonParseError } from '../errors/TonParseError';

export enum TokenType {
  // Literals
  String = 'STRING',
  Number = 'NUMBER',
  Boolean = 'BOOLEAN',
  Null = 'NULL',
  Undefined = 'UNDEFINED',

  // Identifiers and Keywords
  Identifier = 'IDENTIFIER',
  ClassName = 'CLASS_NAME',

  // Delimiters
  LeftBrace = 'LEFT_BRACE',
  RightBrace = 'RIGHT_BRACE',
  LeftBracket = 'LEFT_BRACKET',
  RightBracket = 'RIGHT_BRACKET',
  LeftParen = 'LEFT_PAREN',
  RightParen = 'RIGHT_PAREN',

  // Operators
  Equals = 'EQUALS',
  Colon = 'COLON',
  Comma = 'COMMA',
  Pipe = 'PIPE',
  AtSign = 'AT_SIGN',
  Slash = 'SLASH',
  SchemaWildcard = 'SCHEMA_WILDCARD',

  // Type Hints
  StringHint = 'STRING_HINT',     // $
  NumberHint = 'NUMBER_HINT',     // %
  BooleanHint = 'BOOLEAN_HINT',   // &
  DateHint = 'DATE_HINT',         // ^

  // Special
  Enum = 'ENUM',
  EnumSet = 'ENUM_SET',
  Guid = 'GUID',

  // Comments
  Comment = 'COMMENT',

  // Headers
  SchemaMarker = 'SCHEMA_MARKER', // #!
  HeaderMarker = 'HEADER_MARKER', // #@

  // Control
  EndOfFile = 'EOF',
  NewLine = 'NEWLINE'
}

export interface Token {
  type: TokenType;
  value: any;
  line: number;
  column: number;
  raw?: string;
}

/** A token with its half-open source range, for editors and other tooling. */
export interface SpannedToken extends Token {
  start: number;
  end: number;
  /** Stands in for a literal that failed to scan, such as an unterminated string. */
  broken?: boolean;
}

export interface LexicalError {
  message: string;
  start: number;
  end: number;
}

export interface TolerantTokens {
  tokens: SpannedToken[];
  comments: { start: number; end: number }[];
  errors: LexicalError[];
}

export class TonLexer {
  private input: string;
  private position: number = 0;
  private line: number = 1;
  private column: number = 1;
  private tokens: Token[] = [];

  readonly comments: string[] = [];
  private commentRanges: { start: number; end: number }[] = [];
  schemaStart?: number;

  constructor(input: string, private readonly allowComments = true) {
    this.input = input;
  }

  public tokenize(): Token[] {
    while (!this.isAtEnd()) {
      this.skipWhitespaceAndComments();
      if (this.isAtEnd()) break;

      const token = this.nextToken();
      if (token && token.type !== TokenType.Comment) {
        this.tokens.push(token);
      }
    }

    this.tokens.push(this.createToken(TokenType.EndOfFile, null));
    return this.tokens;
  }

  /**
   * Tokenizes the whole input, recording each token's source range. A lexical error is
   * collected and scanning resumes after it, where tokenize() would stop.
   */
  public tokenizeTolerant(): TolerantTokens {
    const tokens: SpannedToken[] = [];
    const errors: LexicalError[] = [];
    while (!this.isAtEnd()) {
      const { position } = this;
      try {
        this.skipWhitespaceAndComments();
      } catch (error) {
        // Only an unterminated block comment reaches here: the rest of the input is inside it.
        errors.push(this.lexicalError(error, this.position > position ? position : this.position, this.input.length));
        this.position = this.input.length;
        break;
      }
      if (this.isAtEnd()) break;

      const start = this.position;
      const startLine = this.line;
      const startColumn = this.column;
      try {
        const token = this.nextToken();
        if (token) tokens.push({ ...token, start, end: this.position });
      } catch (error) {
        // Resume on the next line after a broken literal, otherwise on the next character.
        this.position = start;
        this.line = startLine;
        this.column = startColumn;
        const quoted = /["'`]/.test(this.peek());
        do this.advance();
        while (quoted && !this.isAtEnd() && this.peek() !== '\n' && this.peek() !== '\r');
        errors.push(this.lexicalError(error, start, this.position));
        // Keep a value in place of a broken string so what follows it still reads normally.
        if (quoted) {
          tokens.push({
            type: TokenType.String, value: '', line: startLine, column: startColumn,
            start, end: this.position, broken: true
          });
        }
      }
    }
    tokens.push({ ...this.createToken(TokenType.EndOfFile, null), start: this.input.length, end: this.input.length });
    return { tokens, comments: this.commentRanges, errors };
  }

  private lexicalError(error: unknown, start: number, end: number): LexicalError {
    if (!(error instanceof TonParseError)) throw error;
    return { message: error.message.replace(/^Parse error at line \d+, column \d+: /, ''), start, end };
  }

  public nextToken(): Token | null {
    const char = this.peek();

    // Handle structural tokens
    switch (char) {
      case '{': {
        // Check if this might be a braced GUID
        const bracedGuid = this.tryToScanBracedGuid();
        if (bracedGuid) {
          return bracedGuid;
        }
        return this.consumeChar(TokenType.LeftBrace);
      }
      case '}': return this.consumeChar(TokenType.RightBrace);
      case '[': return this.consumeChar(TokenType.LeftBracket);
      case ']': return this.consumeChar(TokenType.RightBracket);
      case '(': return this.consumeChar(TokenType.LeftParen);
      case ')': return this.consumeChar(TokenType.RightParen);
      case '=': return this.consumeChar(TokenType.Equals);
      case ':': return this.consumeChar(TokenType.Colon);
      case ',': return this.consumeChar(TokenType.Comma);
      case '$': return this.consumeChar(TokenType.StringHint);
      case '%': return this.consumeChar(TokenType.NumberHint);
      case '&': return this.consumeChar(TokenType.BooleanHint);
      case '^': return this.consumeChar(TokenType.DateHint);
      case '#':
        if (this.peek(1) === '!') {
          this.schemaStart ??= this.position;
          this.advance();
          this.advance();
          return this.createToken(TokenType.SchemaMarker, '#!');
        }
        // Check for header marker #@
        if (this.peek(1) === '@') {
          this.advance(); // consume #
          this.advance(); // consume @
          return this.createToken(TokenType.HeaderMarker, '#@');
        }
        return this.consumeChar(TokenType.Identifier); // Handle # for instance counts
      case '@': return this.consumeChar(TokenType.AtSign);
      case '/':
        if (this.isSchemaWildcard()) {
          this.advance();
          this.advance();
          return this.createToken(TokenType.SchemaWildcard, '/*');
        }
        // Only return Slash token if not followed by / or * (comments are handled in skipWhitespaceAndComments)
        if (this.peek(1) !== '/' && this.peek(1) !== '*') {
          return this.consumeChar(TokenType.Slash);
        }
        // If it's a comment, it should have been skipped by skipWhitespaceAndComments
        throw new TonParseError(`Unexpected character '${char}'`, this.line, this.column);
      case '|': return this.scanEnum();
      case '"': return this.scanString();
      case '`': return this.scanTemplateString();
      case "'": return this.scanSingleQuoteString();
    }

    // Try to scan as GUID first if it could be one (starts with hex digit)
    if (this.isHexDigit(char)) {
      const startLine = this.line;
      const startColumn = this.column;
      const guidValue = this.tryToScanGuid();
      if (guidValue) {
        return {
          type: TokenType.Guid,
          value: guidValue,
          line: startLine,
          column: startColumn
        };
      }
    }

    // Handle numbers (but could also be numeric property names)
    if (this.isDigit(char) || (char === '-' && this.isDigit(this.peek(1)))) {
      return this.scanNumberOrNumericProperty();
    }

    // Handle keywords and identifiers
    if (this.isAlpha(char) || char === '_') {
      return this.scanIdentifierOrKeyword();
    }

    throw new TonParseError(`Unexpected character '${char}'`, this.line, this.column);
  }

  private scanString(): Token {
    const startLine = this.line;
    const startColumn = this.column;

    // Check for triple-quoted string
    if (this.peek(1) === '"' && this.peek(2) === '"') {
      return this.scanTripleQuotedString();
    }

    this.advance(); // consume opening "
    let value = '';

    while (!this.isAtEnd() && this.peek() !== '"') {
      if (this.peek() === '\\') {
        this.advance();
        value += this.scanEscapeSequence();
      } else {
        if (this.peek() === '\n') {
          throw new TonParseError(`Unterminated string`, startLine, startColumn);
        }
        value += this.advance();
      }
    }

    if (this.isAtEnd()) {
      throw new TonParseError(`Unterminated string`, startLine, startColumn);
    }

    this.advance(); // consume closing "
    return {
      type: TokenType.String,
      value,
      line: startLine,
      column: startColumn
    };
  }

  private scanTripleQuotedString(): Token {
    const startLine = this.line;
    const startColumn = this.column;
    this.advance(); // consume first "
    this.advance(); // consume second "
    this.advance(); // consume third "

    let value = '';

    while (!this.isAtEnd()) {
      if (this.peek() === '"' && this.peek(1) === '"' && this.peek(2) === '"') {
        this.advance();
        this.advance();
        this.advance();
        return {
          type: TokenType.String,
          value: this.processMultilineString(value),
          line: startLine,
          column: startColumn
        };
      }

      const ch = this.advance();
      value += ch === '\\' ? this.scanEscapeSequence() : ch;
    }

    throw new TonParseError(`Unterminated triple-quoted string`, this.line, this.column);
  }

  private processMultilineString(value: string): string {
    const lines = value.replace(/\r\n?/g, '\n').split('\n');
    let first = -1;
    let last = -1;
    let minIndent = Infinity;
    for (let i = 0; i < lines.length; i++) {
      const indent = lines[i].search(/\S/);
      if (indent === -1) continue;
      if (first === -1) first = i;
      last = i;
      minIndent = Math.min(minIndent, indent);
    }
    if (first === -1) return '\n'.repeat(lines.length - 1);
    return lines.slice(first, last + 1).map(line => line.substring(minIndent)).join('\n');
  }

  private scanTemplateString(): Token {
    const startLine = this.line;
    const startColumn = this.column;
    this.advance(); // consume `
    let value = '';

    while (!this.isAtEnd() && this.peek() !== '`') {
      if (this.peek() === '\\') {
        this.advance();
        value += this.scanEscapeSequence();
      } else {
        value += this.advance();
      }
    }

    if (this.isAtEnd()) {
      throw new TonParseError(`Unterminated template string`, this.line, this.column);
    }

    this.advance(); // consume closing `
    return {
      type: TokenType.String,
      value,
      line: startLine,
      column: startColumn
    };
  }

  private scanSingleQuoteString(): Token {
    const startLine = this.line;
    const startColumn = this.column;

    // Check for triple-quoted string
    if (this.peek(1) === "'" && this.peek(2) === "'") {
      return this.scanTripleSingleQuotedString();
    }

    this.advance(); // consume '
    let value = '';

    while (!this.isAtEnd() && this.peek() !== "'") {
      if (this.peek() === '\\') {
        this.advance();
        value += this.scanEscapeSequence();
      } else {
        value += this.advance();
      }
    }

    if (this.isAtEnd()) {
      throw new TonParseError(`Unterminated string`, startLine, startColumn);
    }

    this.advance(); // consume closing '
    return {
      type: TokenType.String,
      value,
      line: startLine,
      column: startColumn
    };
  }

  private scanTripleSingleQuotedString(): Token {
    const startLine = this.line;
    const startColumn = this.column;
    this.advance(); // consume first '
    this.advance(); // consume second '
    this.advance(); // consume third '

    let value = '';
    while (!this.isAtEnd()) {
      if (this.peek() === "'" && this.peek(1) === "'" && this.peek(2) === "'") {
        this.advance();
        this.advance();
        this.advance();
        return {
          type: TokenType.String,
          value: this.processMultilineString(value),
          line: startLine,
          column: startColumn
        };
      }

      const ch = this.advance();
      value += ch === '\\' ? this.scanEscapeSequence() : ch;
    }

    throw new TonParseError(`Unterminated triple-quoted string`, startLine, startColumn);
  }

  private scanNumberOrNumericProperty(): Token {
    const startColumn = this.column;
    const startLine = this.line;
    let value = '';

    // Check if negative
    const isNegative = this.peek() === '-';
    if (isNegative) {
      value += this.advance();
    }

    if (this.peek() === '0' && /[xXbB]/.test(this.peek(1))) {
      const binary = this.peek(1).toLowerCase() === 'b';
      value += this.advance() + this.advance();
      const start = this.position;
      while (binary ? /[01]/.test(this.peek()) : this.isHexDigit(this.peek())) {
        value += this.advance();
      }
      if (this.position === start || this.isAlphaNumeric(this.peek())) {
        throw new TonParseError(binary ? 'Invalid binary number' : 'Invalid hex number', startLine, startColumn);
      }
      const numeric = Number(value.replace(/^-/, ''));
      return {
        type: TokenType.Number, raw: value, value: isNegative ? -numeric : numeric,
        line: startLine, column: startColumn
      };
    }

    // Scan integer part
    while (this.isDigit(this.peek())) {
      value += this.advance();
    }

    // Check if this might be a numeric property name with alphanumeric chars
    const exponent = /[eE]/.test(this.peek()) && (this.isDigit(this.peek(1)) ||
      (/[+-]/.test(this.peek(1)) && this.isDigit(this.peek(2))));
    if (!isNegative && !exponent && (this.isAlpha(this.peek()) || this.peek() === '_')) {
      // It's an identifier that starts with numbers
      while (this.isAlphaNumeric(this.peek()) || this.peek() === '_') {
        value += this.advance();
      }
      return {
        type: TokenType.Identifier,
        value,
        line: startLine,
        column: startColumn
      };
    }

    // Check for decimal part
    if (this.peek() === '.' && this.isDigit(this.peek(1))) {
      value += this.advance(); // consume .
      while (this.isDigit(this.peek())) {
        value += this.advance();
      }
    }

    // Check for scientific notation
    const expChar = this.peek();
    if (expChar === 'e' || expChar === 'E') {
      const lookahead = this.peek(1);
      if (this.isDigit(lookahead) || ((lookahead === '+' || lookahead === '-') && this.isDigit(this.peek(2)))) {
        value += this.advance(); // consume e/E
        if (this.peek() === '+' || this.peek() === '-') {
          value += this.advance();
        }
        while (this.isDigit(this.peek())) {
          value += this.advance();
        }
      }
    }

    return {
      type: TokenType.Number,
      value: parseFloat(value),
      raw: value,
      line: startLine,
      column: startColumn
    };
  }

  private scanEnum(): Token {
    const startLine = this.line;
    const startColumn = this.column;
    this.advance(); // consume first |

    const values: string[] = [];
    let current = '';

    while (!this.isAtEnd()) {
      const char = this.peek();

      if (char === '|') {
        if (current) {
          values.push(current);
          current = '';
        }
        this.advance();

        // Check if this closes the enum
        if (!this.isAlpha(this.peek()) && this.peek() !== '_') {
          break;
        }
      } else if (this.isAlpha(char) || this.isDigit(char) || char === '_') {
        current += this.advance();
      } else {
        break;
      }
    }

    if (values.length === 0 && current) {
      values.push(current);
    }

    if (values.length === 0) {
      // Empty enum set ||
      return {
        type: TokenType.EnumSet,
        value: [],
        line: startLine,
        column: startColumn
      };
    } else if (values.length === 1) {
      return {
        type: TokenType.Enum,
        value: values[0],
        line: startLine,
        column: startColumn
      };
    } else {
      return {
        type: TokenType.EnumSet,
        value: values,
        line: startLine,
        column: startColumn
      };
    }
  }

  private scanIdentifierOrKeyword(): Token {
    const startColumn = this.column;
    const startLine = this.line;
    let value = '';

    while (this.isAlphaNumeric(this.peek()) || this.peek() === '_' || this.peek() === '-') {
      value += this.advance();
    }

    // Check for boolean keywords
    if (value === 'true' || value === 'false') {
      return {
        type: TokenType.Boolean,
        value: value === 'true',
        line: startLine,
        column: startColumn
      };
    }

    // Check for null/undefined
    if (value === 'null') {
      return {
        type: TokenType.Null,
        value: null,
        line: startLine,
        column: startColumn
      };
    }

    if (value === 'undefined') {
      return {
        type: TokenType.Undefined,
        value: undefined,
        line: startLine,
        column: startColumn
      };
    }

    // Check if it's a class name (starts with capital)
    const tokenType = (value[0] >= 'A' && value[0] <= 'Z') ? TokenType.ClassName : TokenType.Identifier;

    return {
      type: tokenType,
      value,
      line: startLine,
      column: startColumn
    };
  }

  private tryToScanBracedGuid(): Token | null {
    // Check for {GUID} pattern
    if (this.peek() !== '{') return null;

    const startPos = this.position;
    const startCol = this.column;
    const startLn = this.line;

    this.advance(); // consume {

    // Try to scan the GUID part
    const guidValue = this.tryToScanGuid();

    if (guidValue && this.peek() === '}') {
      this.advance(); // consume }
      return {
        type: TokenType.Guid,
        value: guidValue,
        line: startLn,
        column: startCol
      };
    }

    // Not a braced GUID, reset
    this.position = startPos;
    this.column = startCol;
    this.line = startLn;
    return null;
  }

  private tryToScanGuid(): string | null {
    // GUID pattern: 8-4-4-4-12 hex digits
    const startPos = this.position;
    const startCol = this.column;
    const startLn = this.line;
    const parts = [8, 4, 4, 4, 12];
    let guid = '';

    for (let i = 0; i < parts.length; i++) {
      if (i > 0) {
        if (this.peek() !== '-') {
          // Not a GUID, reset position and column
          this.position = startPos;
          this.column = startCol;
          this.line = startLn;
          return null;
        }
        guid += this.advance(); // consume '-'
      }

      for (let j = 0; j < parts[i]; j++) {
        if (!this.isHexDigit(this.peek())) {
          // Not a GUID, reset position and column
          this.position = startPos;
          this.column = startCol;
          this.line = startLn;
          return null;
        }
        guid += this.advance();
      }
    }

    return guid;
  }

  private scanEscapeSequence(): string {
    const char = this.advance();
    switch (char) {
      case 'n': return '\n';
      case 'b': return '\b';
      case 'f': return '\f';
      case 't': return '\t';
      case 'r': return '\r';
      case '\\': return '\\';
      case '"': return '"';
      case "'": return "'";
      case '`': return '`';
      case 'u': {
        // Unicode escape sequence \uXXXX
        let hex = '';
        for (let i = 0; i < 4; i++) {
          if (this.isAtEnd()) break;
          const hexChar = this.peek();
          if (this.isHexDigit(hexChar)) {
            hex += this.advance();
          } else {
            break;
          }
        }
        if (hex.length === 4) {
          return String.fromCharCode(parseInt(hex, 16));
        }
        throw new TonParseError('Invalid unicode escape', this.line, this.column);
      }
      default: return char;
    }
  }

  private isSchemaWildcard(): boolean {
    // Only in a schema can /*/ introduce a wildcard path component.
    return this.schemaStart !== undefined && this.input.startsWith('/*/', this.position);
  }

  private skipWhitespaceAndComments(): void {
    while (!this.isAtEnd()) {
      const char = this.peek();

      if (/\s/.test(char)) {
        this.advance();
      } else if (char === '/' && (this.peek(1) === '/' || this.peek(1) === '*')) {
        if (this.isSchemaWildcard()) break;
        if (!this.allowComments) {
          throw new TonParseError('Comments are disabled', this.line, this.column);
        }
        const start = this.position;
        if (this.peek(1) === '/') {
          while (!this.isAtEnd() && this.peek() !== '\n' && this.peek() !== '\r') this.advance();
        } else {
          this.skipBlockComment();
        }
        this.commentRanges.push({ start, end: this.position });
        // The schema text, including its comments, is retained separately.
        if (this.schemaStart === undefined) this.comments.push(this.input.slice(start, this.position));
      } else {
        break;
      }
    }
  }

  private skipBlockComment(): void {
    const { line, column } = this;
    this.advance();
    this.advance();
    while (!this.isAtEnd()) {
      if (this.peek() === '*' && this.peek(1) === '/') {
        this.advance();
        this.advance();
        return;
      }
      this.advance();
    }
    throw new TonParseError('Unterminated block comment', line, column);
  }

  private consumeChar(type: TokenType): Token {
    const startColumn = this.column;
    const char = this.advance();
    return {
      type,
      value: char,
      line: this.line,
      column: startColumn
    };
  }

  private createToken(type: TokenType, value: any): Token {
    // Calculate the correct column position for the start of the token
    let tokenColumn = this.column;
    if (typeof value === 'string' && value.length > 0) {
      tokenColumn = Math.max(1, this.column - value.length);
    } else if (type !== TokenType.EndOfFile) {
      tokenColumn = Math.max(1, this.column - 1);
    }

    return {
      type,
      value,
      line: this.line,
      column: tokenColumn
    };
  }

  private advance(): string {
    const char = this.input[this.position++];
    if (char === '\n' || (char === '\r' && this.peek() !== '\n')) {
      this.line++;
      this.column = 1;
    } else {
      this.column++;
    }
    return char;
  }

  private peek(offset: number = 0): string {
    const pos = this.position + offset;
    return pos < this.input.length ? this.input[pos] : '\0';
  }

  private isAtEnd(): boolean {
    return this.position >= this.input.length;
  }

  private isDigit(char: string): boolean {
    return char >= '0' && char <= '9';
  }

  private isHexDigit(char: string): boolean {
    return this.isDigit(char) ||
           (char >= 'a' && char <= 'f') ||
           (char >= 'A' && char <= 'F');
  }

  private isAlpha(char: string): boolean {
    return (char >= 'a' && char <= 'z') ||
           (char >= 'A' && char <= 'Z');
  }

  private isAlphaNumeric(char: string): boolean {
    return this.isAlpha(char) || this.isDigit(char);
  }
}
