"""
TonParser - Parser for TON format
Copyright (c) 2024 DevPossible, LLC
"""

import asyncio
from dataclasses import dataclass
from typing import Optional, Any, List
from ..lexer import TonLexer, Token, TokenType
from ..models import TonDocument, TonObject, TonValue, TonArray
from ..errors import TonParseError
from ..schema import TonSchemaDefinition, TonPropertySchema, TonValidationRule, ValidationRuleType

_RULES = {
    "required": (ValidationRuleType.REQUIRED, 0),
    "notNull": (ValidationRuleType.NOT_NULL, 0),
    "min": (ValidationRuleType.MIN, 1),
    "max": (ValidationRuleType.MAX, 1),
    "range": (ValidationRuleType.RANGE, 2),
    "minLength": (ValidationRuleType.MIN_LENGTH, 1),
    "maxLength": (ValidationRuleType.MAX_LENGTH, 1),
    "minCount": (ValidationRuleType.MIN_COUNT, 1),
    "maxCount": (ValidationRuleType.MAX_COUNT, 1),
    "unique": (ValidationRuleType.UNIQUE, 0),
    "format": (ValidationRuleType.FORMAT, 1),
}
_TYPES = {
    "string",
    "number",
    "int",
    "integer",
    "float",
    "bool",
    "boolean",
    "array",
    "object",
    "date",
    "guid",
}
_NAMES = (TokenType.IDENTIFIER, TokenType.CLASS_NAME, TokenType.STRING, TokenType.NUMBER)


@dataclass
class TonParseOptions:
    """Options for parsing TON format."""

    allow_trailing_comma: bool = False
    strict_mode: bool = False
    allow_partial: bool = False


class TonParser:
    """Parser for TON format."""

    def __init__(self, options: Optional[TonParseOptions] = None, **kwargs: Any):
        # Handle keyword arguments for backward compatibility
        if options is None and kwargs:
            options = TonParseOptions(**kwargs)
        self.options = options or TonParseOptions()
        self.tokens: List[Token] = []
        self.errors: List[TonParseError] = []
        self.current = 0

    def parse(self, text: str) -> TonDocument:
        """Parse TON text into a document."""
        lexer = TonLexer(text)
        self.tokens = lexer.tokenize()
        self.current = 0

        doc = TonDocument()
        self.errors = doc.errors
        doc.comments = lexer.comments
        if self._match(TokenType.HEADER):
            while True:
                self._match(TokenType.AT)
                name = self._consume(TokenType.IDENTIFIER, "Expected header name")
                self._consume(TokenType.EQUALS, "Expected =")
                if self.options.strict_mode and name.value in doc.header:
                    raise TonParseError("Duplicate property in header", name.line, name.column)
                doc.header[name.value] = self._consume(
                    TokenType.STRING, "Expected header value"
                ).value
                if not self._match(TokenType.COMMA):
                    break
        try:
            doc.set_root(self._parse_value())
        except RecursionError as exc:
            token = self._peek()
            raise TonParseError("Nesting limit exceeded", token.line, token.column) from exc
        while self._match(TokenType.SCHEMA):
            start = self._peek()
            schema = self._parse_schema()
            if doc.schemas.has_schema(schema.class_name):
                raise TonParseError("Duplicate schema", start.line, start.column)
            doc.schemas.add_schema(schema)

        if not self._is_at_end():
            token = self._peek()
            raise TonParseError("Unexpected content after parsing", token.line, token.column)

        return doc

    def parse_file(self, file_path: str) -> TonDocument:
        """Parse a TON file into a document."""
        if not file_path:
            raise ValueError("file_path cannot be None or empty")

        import os

        if not os.path.exists(file_path):
            raise FileNotFoundError(f"File not found: {file_path}")

        with open(file_path, "r", encoding="utf-8") as f:
            content = f.read()

        return self.parse(content)

    async def parse_file_async(self, file_path: str) -> TonDocument:
        """Parse a TON file into a document asynchronously."""
        # Use separate state for concurrent reads through one parser.
        parser = TonParser(self.options)
        return await asyncio.get_running_loop().run_in_executor(None, parser.parse_file, file_path)

    def _parse_value(self) -> Any:
        """Parse a value."""
        token = self._peek()

        if token.type == TokenType.LEFT_BRACE:
            return self._parse_object()
        elif token.type == TokenType.LEFT_BRACKET:
            return self._parse_array()
        elif token.type in (
            TokenType.STRING,
            TokenType.NUMBER,
            TokenType.BOOLEAN,
            TokenType.NULL,
            TokenType.UNDEFINED,
            TokenType.GUID,
        ):
            value = TonValue(self._advance().value)
            if token.type == TokenType.UNDEFINED:
                value.type_hint = "undefined"
            elif token.type == TokenType.NUMBER and token.raw.lstrip("-").lower().startswith(
                ("0x", "0b")
            ):
                value.type_hint = "hex" if "x" in token.raw.lower() else "binary"
            return value
        elif token.type in (TokenType.ENUM, TokenType.ENUM_SET):
            return self._parse_enum()
        elif token.type in (
            TokenType.STRING_HINT,
            TokenType.NUMBER_HINT,
            TokenType.BOOLEAN_HINT,
            TokenType.DATE_HINT,
        ):
            return self._parse_hinted_value()
        elif token.type == TokenType.CLASS_NAME:
            return self._parse_typed_object()
        elif token.type == TokenType.END_OF_FILE:
            raise TonParseError("Unexpected end of input", token.line, token.column)
        else:
            raise TonParseError(f"Unexpected token: {token.type}", token.line, token.column)

    def _parse_object(
        self, class_name: Optional[str] = None, instance_count: Optional[int] = None
    ) -> TonObject:
        """Parse an object."""
        self._consume(TokenType.LEFT_BRACE, "Expected {")
        obj = TonObject(class_name=class_name, instance_count=instance_count)
        if self._match(TokenType.LEFT_PAREN):
            if class_name is not None:
                token = self._previous()
                raise TonParseError("Duplicate class name", token.line, token.column)
            obj.class_name = str(self._name().value)
            if self._match(TokenType.COLON):
                obj.instance_count = self._instance_count()
            self._consume(TokenType.RIGHT_PAREN, "Expected )")

        while not self._check(TokenType.RIGHT_BRACE) and not self._is_at_end():
            if self._check(TokenType.LEFT_BRACE):
                obj.children.append(self._parse_object())
                self._match(TokenType.COMMA)
                continue
            at = self._match(TokenType.AT)
            name_token = self._name()
            name = name_token.raw if name_token.type == TokenType.NUMBER else name_token.value
            if at:
                name = "@" + name
            if obj.is_metadata(name) or (self.options.strict_mode and obj.has(name)):
                raise TonParseError(
                    f"Duplicate property '{name}'", name_token.line, name_token.column
                )

            # Preserve legacy name:type: value and JSON's "name": value.
            type_hint = None
            if self._match(TokenType.COLON):
                if self._check(TokenType.IDENTIFIER):
                    type_hint = self._advance().value
                    if not self._match(TokenType.COLON):
                        self._consume(TokenType.EQUALS, "Expected = after type annotation")
            elif not self._match(TokenType.EQUALS):
                token = self._peek()
                message = (
                    "Unexpected end of input"
                    if self._is_at_end()
                    else "Unexpected token, expected ="
                )
                raise TonParseError(message, token.line, token.column)

            value = self._parse_value()
            if type_hint and isinstance(value, TonValue):
                value.type_hint = type_hint
            obj.set(name, value)
            self._match(TokenType.COMMA)

        self._close_container(TokenType.RIGHT_BRACE, "Expected }")
        return obj

    def _parse_array(self) -> TonArray:
        """Parse an array."""
        self._consume(TokenType.LEFT_BRACKET, "Expected [")
        arr = TonArray()

        while not self._check(TokenType.RIGHT_BRACKET) and not self._is_at_end():
            arr.add(self._parse_value())

            if (
                not self._is_at_end()
                and not self._match(TokenType.COMMA)
                and not self._check(TokenType.RIGHT_BRACKET)
            ):
                token = self._peek()
                if token.line == self._previous().line:
                    raise TonParseError("Expected comma or ]", token.line, token.column)

        self._close_container(TokenType.RIGHT_BRACKET, "Expected ]")
        return arr

    def _close_container(self, kind: TokenType, message: str) -> None:
        """Recover missing closing delimiters at EOF only when explicitly requested."""
        if self.options.allow_partial and self._is_at_end():
            token = self._peek()
            self.errors.append(TonParseError(message, token.line, token.column))
        else:
            self._consume(kind, message)

    def _parse_enum(self) -> TonValue:
        """Parse an enum."""
        token = self._advance()
        return TonValue(token.value, "enumSet" if token.type == TokenType.ENUM_SET else "enum")

    def _parse_hinted_value(self) -> Any:
        """Parse a hinted value."""
        hint_token = self._advance()
        type_hint_map = {
            TokenType.STRING_HINT: "string",
            TokenType.NUMBER_HINT: "number",
            TokenType.BOOLEAN_HINT: "boolean",
            TokenType.DATE_HINT: "date",
        }
        type_hint = type_hint_map.get(hint_token.type, "unknown")

        value = self._parse_value()
        if isinstance(value, TonValue):
            value.type_hint = type_hint

        return value

    def _parse_typed_object(self) -> TonObject:
        """Parse a typed object."""
        class_name = self._advance().value

        # Check for instance count
        instance_count = None
        if self._check(TokenType.LEFT_PAREN):
            self._advance()  # consume (
            instance_count = self._instance_count()
            self._consume(TokenType.RIGHT_PAREN, "Expected )")

        return self._parse_object(class_name, instance_count)

    def _instance_count(self) -> int:
        token = self._consume(TokenType.NUMBER, "Expected instance count")
        if not isinstance(token.value, int) or token.value < 0:
            raise TonParseError("Invalid instance count", token.line, token.column)
        return token.value

    def _name(self) -> Token:
        token = self._peek()
        if token.type not in _NAMES:
            raise TonParseError("Expected property name", token.line, token.column)
        return self._advance()

    def _parse_schema(self) -> TonSchemaDefinition:
        self._consume(TokenType.LEFT_BRACE, "Expected { after #!")
        name = ""
        if self._match(TokenType.LEFT_PAREN):
            name = str(self._name().value)
            self._consume(TokenType.RIGHT_PAREN, "Expected )")
        schema = TonSchemaDefinition(name)
        while not self._check(TokenType.RIGHT_BRACE):
            path = self._consume(TokenType.PATH, "Expected schema path")
            if schema.has_property(path.value):
                raise TonParseError("Duplicate schema path", path.line, path.column)
            self._consume(TokenType.EQUALS, "Expected = after schema path")
            kind = self._consume(TokenType.IDENTIFIER, "Expected schema type")
            if kind.value not in _TYPES:
                raise TonParseError("Unknown schema type", kind.line, kind.column)
            property_type = kind.value
            if property_type == "array" and self._match(TokenType.COLON):
                item = self._consume(TokenType.IDENTIFIER, "Expected array item type")
                if item.value not in _TYPES:
                    raise TonParseError("Unknown array item type", item.line, item.column)
                property_type += ":" + item.value
            prop = TonPropertySchema(path.value, property_type)
            if self._match(TokenType.LEFT_PAREN):
                while True:
                    prop.add_validation(self._parse_rule())
                    if not self._match(TokenType.COMMA):
                        break
                self._consume(TokenType.RIGHT_PAREN, "Expected ) after schema rules")
            schema.add_property(path.value, prop)
            self._match(TokenType.COMMA)
        self._advance()
        return schema

    def _parse_rule(self) -> TonValidationRule:
        rule = self._consume(TokenType.IDENTIFIER, "Expected schema rule")
        if rule.value not in _RULES:
            raise TonParseError("Unknown schema rule", rule.line, rule.column)
        kind, arity = _RULES[rule.value]
        args = []
        if arity:
            self._consume(TokenType.LEFT_PAREN, "Expected ( after schema rule")
            for index in range(arity):
                if index:
                    self._consume(TokenType.COMMA, "Expected ,")
                arg_type = (
                    TokenType.IDENTIFIER if kind == ValidationRuleType.FORMAT else TokenType.NUMBER
                )
                args.append(self._consume(arg_type, "Expected schema rule argument").value)
            self._consume(TokenType.RIGHT_PAREN, "Expected ) after schema rule argument")
        return TonValidationRule(kind, *args)

    def _match(self, token_type: TokenType) -> bool:
        if not self._check(token_type):
            return False
        self.current += 1
        return True

    def _consume(self, token_type: TokenType, message: str) -> Token:
        """Consume a token of the expected type."""
        if self._check(token_type):
            return self._advance()

        token = self._peek()
        raise TonParseError(message, token.line, token.column)

    def _check(self, token_type: TokenType) -> bool:
        """Check if current token is of expected type."""
        return self.tokens[self.current].type == token_type

    def _advance(self) -> Token:
        """Advance to next token."""
        if not self._is_at_end():
            self.current += 1
        return self._previous()

    def _peek(self) -> Token:
        """Peek at current token."""
        return self.tokens[self.current]

    def _previous(self) -> Token:
        """Get previous token."""
        return self.tokens[self.current - 1]

    def _is_at_end(self) -> bool:
        """Check if at end of tokens."""
        return self._peek().type == TokenType.END_OF_FILE
