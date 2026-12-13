"""
TonLexer - Tokenizer for TON format
Copyright (c) 2024 DevPossible, LLC
"""

from enum import Enum, auto
from dataclasses import dataclass
from typing import List, Any, Match, NoReturn, Tuple
import math
import re
import textwrap
from ..errors import TonParseError


class TokenType(Enum):
    """Token types for TON format."""

    # Literals
    STRING = auto()
    NUMBER = auto()
    BOOLEAN = auto()
    NULL = auto()
    UNDEFINED = auto()

    # Identifiers and Keywords
    IDENTIFIER = auto()
    CLASS_NAME = auto()

    # Delimiters
    LEFT_BRACE = auto()
    RIGHT_BRACE = auto()
    LEFT_BRACKET = auto()
    RIGHT_BRACKET = auto()
    LEFT_PAREN = auto()
    RIGHT_PAREN = auto()

    # Operators
    COLON = auto()
    EQUALS = auto()
    AT = auto()
    HEADER = auto()
    SCHEMA = auto()
    PATH = auto()
    COMMA = auto()
    PIPE = auto()

    # Type Hints
    STRING_HINT = auto()  # $
    NUMBER_HINT = auto()  # %
    BOOLEAN_HINT = auto()  # &
    DATE_HINT = auto()  # ^

    # Special
    ENUM = auto()
    ENUM_SET = auto()
    GUID = auto()

    # Comments
    COMMENT = auto()

    # Control
    END_OF_FILE = auto()
    NEWLINE = auto()


@dataclass
class Token:
    """Represents a lexical token."""

    type: TokenType
    value: Any
    line: int
    column: int
    raw: str = ""


_OPERATORS = {
    "{": TokenType.LEFT_BRACE,
    "}": TokenType.RIGHT_BRACE,
    "[": TokenType.LEFT_BRACKET,
    "]": TokenType.RIGHT_BRACKET,
    "(": TokenType.LEFT_PAREN,
    ")": TokenType.RIGHT_PAREN,
    ":": TokenType.COLON,
    "=": TokenType.EQUALS,
    ",": TokenType.COMMA,
    "$": TokenType.STRING_HINT,
    "%": TokenType.NUMBER_HINT,
    "&": TokenType.BOOLEAN_HINT,
    "^": TokenType.DATE_HINT,
    "@": TokenType.AT,
    "#!": TokenType.SCHEMA,
    "#@": TokenType.HEADER,
}
_KEYWORDS = {
    "true": (TokenType.BOOLEAN, True),
    "false": (TokenType.BOOLEAN, False),
    "null": (TokenType.NULL, None),
    "undefined": (TokenType.UNDEFINED, None),
}
_GUID = r"[0-9a-fA-F]{8}(?:-[0-9a-fA-F]{4}){3}-[0-9a-fA-F]{12}"
# Match at the current position only. The alternatives distinguish a slash in
# a schema path from a comment and keep all punctuation inside quoted strings.
_TOKEN = re.compile(
    r"(?P<space>\s+)"
    r"|(?P<comment>//[^\r\n]*|/\*[\s\S]*?\*/)"
    r"|(?P<guid>\{" + _GUID + r"\}|" + _GUID + r")"
    r"|(?P<operator>[{}()\[\]:=,$%&^]|@(?=[A-Za-z_])|#[@!])"
    r"|(?P<multi>'''[\s\S]*?'''|"
    r'"""[\s\S]*?""")'
    r'|(?P<string>"(?:[^"\\\r\n]|\\[\s\S])*"|'
    r"'(?:[^'\\\r\n]|\\[\s\S])*'|`(?:[^`\\]|\\[\s\S])*`)"
    r"|(?P<enum>\|\||\|(?:[A-Za-z_0-9]+\|)+)"
    r"|(?P<path>/(?![/*])[A-Za-z_0-9.*-]+(?:/[A-Za-z_0-9.*-]+)*)"
    r"|(?P<identifier>[A-Za-z_][A-Za-z_0-9.]*|[0-9]+[A-Za-z_][A-Za-z_0-9]*(?=\s*[:=]))"
    r"|(?P<number>-?(?:0[xX][0-9a-fA-F]+|0[bB][01]+|"
    r"[0-9]+(?:\.[0-9]+)?(?:[eE][+-]?[0-9]+)?)(?![\w.]))"
)
_ESCAPE = re.compile(r"\\(u[0-9a-fA-F]{4}|[\s\S])")
_ESCAPES = {"n": "\n", "r": "\r", "t": "\t", "b": "\b", "f": "\f", "/": "/", "\n": "\n"}


def _decode_escape(match: Match[str]) -> str:
    code = match[1]
    if code.startswith("u"):
        if len(code) != 5:
            raise ValueError("Invalid unicode escape")
        return chr(int(code[1:], 16))
    if code in "\"'`\\":
        return code
    return _ESCAPES.get(code, match[0])


class TonLexer:
    """Lexer for TON format. Comments are recorded separately from data tokens."""

    GUID_PATTERN = re.compile("^" + _GUID + "$")

    def __init__(self, text: str):
        self.text = text
        self.position = 0
        self.line = 1
        self.column = 1
        self.tokens: List[Token] = []
        self.comments: List[str] = []

    def tokenize(self) -> List[Token]:
        """Tokenize the input text with one-based start coordinates."""
        if self.tokens and self.tokens[-1].type == TokenType.END_OF_FILE:
            return self.tokens
        if self.text.startswith("\ufeff"):
            self.position = 1
        while self.position < len(self.text):
            match = _TOKEN.match(self.text, self.position)
            if not match:
                self._invalid_token()
            raw = match[0]
            kind = match.lastgroup or ""
            if kind == "comment":
                self.comments.append(raw)
            elif kind != "space":
                token_type, value = self._decode(kind, raw)
                self.tokens.append(Token(token_type, value, self.line, self.column, raw))

            self.position = match.end()
            if "\n" in raw or "\r" in raw:
                normalized = raw.replace("\r\n", "\n").replace("\r", "\n")
                self.line += normalized.count("\n")
                self.column = len(normalized) - normalized.rfind("\n")
            else:
                self.column += len(raw)
        self.tokens.append(Token(TokenType.END_OF_FILE, None, self.line, self.column))
        return self.tokens

    def _decode(self, kind: str, raw: str) -> Tuple[TokenType, Any]:
        if kind == "operator":
            return _OPERATORS[raw], raw
        if kind == "identifier":
            if raw in _KEYWORDS:
                return _KEYWORDS[raw]
            name_type = TokenType.CLASS_NAME if raw[0].isupper() else TokenType.IDENTIFIER
            return name_type, raw
        if kind == "guid":
            return TokenType.GUID, raw.strip("{}")
        if kind == "path":
            return TokenType.PATH, raw
        if kind == "enum":
            if raw == "||":
                return TokenType.ENUM_SET, []
            values = raw[1:-1].split("|")
            if len(values) > 1:
                return TokenType.ENUM_SET, values
            return TokenType.ENUM, values[0]
        if kind in ("multi", "string"):
            if kind == "multi":
                value = raw[3:-3].replace("\r\n", "\n").replace("\r", "\n")
                value = textwrap.dedent(value)
                if value.strip():
                    value = value.strip("\n")
            else:
                if self.text.startswith(('"""', "'''"), self.position):
                    raise TonParseError("Unterminated multi-line string", self.line, self.column)
                value = raw[1:-1]
            if "\\" in value:
                try:
                    value = _ESCAPE.sub(_decode_escape, value)
                    if "\\u" in raw:
                        # Combine JSON surrogate pairs and reject unmatched surrogates.
                        value = value.encode("utf-16-le", "surrogatepass").decode("utf-16-le")
                except ValueError as exc:
                    raise TonParseError("Invalid unicode escape", self.line, self.column) from exc
            return TokenType.STRING, value

        try:
            if raw.lstrip("-").lower().startswith(("0x", "0b")):
                return TokenType.NUMBER, int(raw, 0)
            if "." not in raw and "e" not in raw.lower():
                return TokenType.NUMBER, int(raw)
            number = float(raw)
        except ValueError as exc:
            raise TonParseError("Invalid number", self.line, self.column) from exc
        if not math.isfinite(number):
            raise TonParseError("Number overflow", self.line, self.column)
        return TokenType.NUMBER, number

    def _invalid_token(self) -> NoReturn:
        char = self.text[self.position]
        prefix = self.text[self.position : self.position + 2].lower()
        if char in "\"'`":
            message = "Unterminated string"
        elif char == "|":
            message = "Invalid enum"
        elif prefix == "/*":
            message = "Unterminated block comment"
        elif prefix == "0x":
            message = "Invalid hex number"
        elif prefix == "0b":
            message = "Invalid binary number"
        elif char.isdigit() or char == "-":
            message = "Invalid number"
        else:
            message = f"Unexpected character '{char}'"
        raise TonParseError(message, self.line, self.column)
