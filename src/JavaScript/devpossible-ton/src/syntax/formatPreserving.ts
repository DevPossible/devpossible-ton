/**
 * Layout-only formatting. Every token and comment is written back exactly as it was
 * spelled; only the whitespace between them changes.
 */

import { SpannedToken, TokenType } from '../lexer/TonLexer';
import { parseSyntax } from './TonSyntaxTree';

export interface PreservingFormatOptions {
  indentSize?: number;
  insertSpaces?: boolean;
  /** A one-line object or array longer than this is broken onto several lines. */
  maxLineLength?: number;
}

interface Piece {
  start: number;
  end: number;
  type?: TokenType;
  comment?: boolean;
}

const opening = new Set([TokenType.LeftBrace, TokenType.LeftBracket]);
const closing = new Set([TokenType.RightBrace, TokenType.RightBracket]);
const tightAfter = new Set([
  TokenType.LeftBracket, TokenType.LeftParen, TokenType.AtSign, TokenType.StringHint,
  TokenType.NumberHint, TokenType.BooleanHint, TokenType.DateHint, TokenType.SchemaWildcard
]);
const tightBefore = new Set([
  TokenType.RightBracket, TokenType.RightParen, TokenType.Comma, TokenType.Colon
]);

/** Returns the input unchanged when it has syntax errors. */
export function formatPreserving(text: string, options: PreservingFormatOptions = {}): string {
  const tree = parseSyntax(text);
  if (tree.errors.length) return text;

  const eol = text.includes('\r\n') ? '\r\n' : '\n';
  const unit = options.insertSpaces === false ? '\t' : ' '.repeat(options.indentSize ?? 4);
  const pieces: Piece[] = [
    ...tree.tokens.filter((token: SpannedToken) => token.type !== TokenType.EndOfFile)
      .map(token => ({ start: token.start, end: token.end, type: token.type })),
    ...tree.comments.map(comment => ({ ...comment, comment: true }))
  ].sort((a, b) => a.start - b.start);

  const expanded = expandedContainers(text, pieces, options.maxLineLength ?? 100);
  const out: string[] = [];
  const stack: { expanded: boolean; object: boolean }[] = [];
  let parens = 0;
  let previous: Piece | undefined;

  pieces.forEach((piece, index) => {
    const container = stack[stack.length - 1];
    const closes = !!piece.type && closing.has(piece.type);
    if (closes) stack.pop();

    if (previous) {
      const gap = text.slice(previous.end, piece.start);
      const breaks = (gap.match(/\n|\r(?!\n)/g) ?? []).length;
      const previousText = text.slice(previous.start, previous.end);
      const lineComment = previous.comment && previousText.startsWith('//');
      const emptyContainer = closes && !!previous.type && opening.has(previous.type);
      let newline = breaks > 0 || lineComment;
      // A comment that trailed a line stays on it.
      const startsClass = piece.type === TokenType.LeftParen && previous.type === TokenType.LeftBrace;
      if (!newline && !piece.comment && !startsClass && !emptyContainer && parens === 0 && container?.expanded) {
        newline = closes || (!!previous.type && opening.has(previous.type)) ||
          (container.object && previous.type === TokenType.Comma);
      }
      if (piece.type === TokenType.SchemaMarker) newline = true;

      if (newline) {
        const blank = breaks > 1 && !closes && !(previous.type && opening.has(previous.type));
        out.push(eol + (blank ? eol : ''), unit.repeat(stack.length + (parens > 0 ? 1 : 0)));
      } else if (needsSpace(text, previous, piece, gap)) {
        out.push(' ');
      }
    }
    out.push(text.slice(piece.start, piece.end));

    if (piece.type && opening.has(piece.type)) {
      stack.push({ expanded: expanded.has(index), object: piece.type === TokenType.LeftBrace });
    }
    if (piece.type === TokenType.LeftParen) parens++;
    if (piece.type === TokenType.RightParen) parens--;
    previous = piece;
  });

  const result = out.join('') + eol;
  return sameContent(text, result) ? result : text;
}

/** Indexes of the opening pieces whose contents belong on their own lines. */
function expandedContainers(text: string, pieces: Piece[], maxLineLength: number): Set<number> {
  const expanded = new Set<number>();
  const open: number[] = [];
  pieces.forEach((piece, index) => {
    if (!piece.type) return;
    if (opening.has(piece.type)) open.push(index);
    if (closing.has(piece.type)) {
      const from = open.pop();
      if (from === undefined) return;
      const source = text.slice(pieces[from].start, piece.end);
      if (/[\r\n]/.test(source) || source.length > maxLineLength) {
        expanded.add(from);
        // Whatever encloses a broken container is broken too.
        open.forEach(outer => expanded.add(outer));
      }
    }
  });
  return expanded;
}

function needsSpace(text: string, previous: Piece, piece: Piece, gap: string): boolean {
  if (previous.comment || piece.comment) return true;
  // (name#3): "#" on its own only marks an instance count.
  const isCount = (p: Piece) => p.end - p.start === 1 && text[p.start] === '#';
  if (isCount(previous) || isCount(piece)) return false;
  const before = previous.type!;
  const after = piece.type!;
  if (before === TokenType.LeftBrace) return after !== TokenType.RightBrace && after !== TokenType.LeftParen;
  if (after === TokenType.RightBrace) return true;
  if (tightAfter.has(before) || tightBefore.has(after)) return false;
  // "name:type" stays tight; "name: value" keeps the space it had.
  if (before === TokenType.Colon) return gap.length > 0;
  // Schema paths are tight. A slash after "{" or "," starts a new path.
  if (before === TokenType.Slash) return false;
  if (after === TokenType.Slash || after === TokenType.SchemaWildcard) {
    return before === TokenType.Comma || before === TokenType.RightParen;
  }
  // string(required), min(0), enum(name)
  if (after === TokenType.LeftParen) return before === TokenType.Equals || before === TokenType.SchemaMarker;
  return true;
}

function sameContent(before: string, after: string): boolean {
  const spellings = (text: string) => {
    const tree = parseSyntax(text);
    return JSON.stringify([
      tree.errors.length,
      tree.tokens.map(token => text.slice(token.start, token.end)),
      tree.comments.map(comment => text.slice(comment.start, comment.end))
    ]);
  };
  return spellings(before) === spellings(after);
}
