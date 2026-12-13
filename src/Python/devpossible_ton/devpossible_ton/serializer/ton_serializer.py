"""
TonSerializer - Serializer for TON format
Copyright (c) 2024 DevPossible, LLC
"""

import json
import math
import re
from typing import List, Optional, Any

from ..errors import TonSerializationError
from ..lexer import TonLexer
from ..models import TonDocument, TonObject, TonValue, TonArray, TonEnum, TonEnumSet
from ..schema import TonSchemaDefinition
from .ton_serialize_options import TonSerializeOptions, TonFormatStyle

_KEY = re.compile(r"[A-Za-z_][A-Za-z_0-9]*|[0-9]+")
_RESERVED = {"true", "false", "null", "undefined", "enum", "enumset"}
_PREFIXES = {"string": "$", "number": "%", "boolean": "&", "date": "^"}


class TonSerializer:
    """Serializer for TON format."""

    def __init__(self, options: Optional[TonSerializeOptions] = None):
        self.options = options or TonSerializeOptions()

    def serialize(self, document: TonDocument) -> str:
        """Serialize the current model, including retained comments and schemas."""
        result = list(document.comments) if self.options.preserve_comments else []
        header = dict(document.header)
        if self.options.include_header:
            header.setdefault("tonVersion", self.options.ton_version)
            if self.options.schema_file:
                header["schema"] = self.options.schema_file
        if header:
            result.append("#@ " + ", @".join(f"{k} = {self._quote(v)}" for k, v in header.items()))
        try:
            result.append(self._serialize_value(document.get_root(), 0))
        except RecursionError as exc:
            raise TonSerializationError("Circular reference or nesting limit exceeded") from exc
        if self.options.include_schema:
            result.extend(self._serialize_schema(s) for s in document.schemas.schemas)
        return self.options.line_ending.join(result)

    def _serialize_schema(self, schema: TonSchemaDefinition) -> str:
        label = f"({self._key(schema.class_name)})" if schema.class_name else ""
        properties = []
        for path, prop in schema.properties.items():
            rules = []
            for rule in prop.validations:
                first, *rest = rule.rule_type.value.split("_")
                name = first + "".join(word.title() for word in rest)
                if rule.parameters:
                    name += "(" + ", ".join(map(str, rule.parameters)) + ")"
                rules.append(name)
            suffix = "(" + ", ".join(rules) + ")" if rules else ""
            properties.append(f"{path} = {prop.type}{suffix}")
        return "#! {" + label + " " + ", ".join(properties) + " }"

    def _serialize_value(self, value: Any, level: int) -> str:
        if isinstance(value, (TonObject, dict)):
            return self._serialize_object(value, level)
        if isinstance(value, (TonArray, list)):
            source = value.items if isinstance(value, TonArray) else value
            items = [self._serialize_value(item, level + 1) for item in source]
            return self._collection("[", items, "]", level, self.options.array_separator)
        if isinstance(value, (TonEnum, TonEnumSet)):
            return str(value)
        hint = None
        if isinstance(value, TonValue):
            hint = value.type_hint
            value = value.value
        if hint in ("enum", "enumSet"):
            if hint == "enumSet" and not value:
                return "||"
            return str(TonEnum(value))
        if value is None:
            return "undefined" if hint == "undefined" else "null"
        prefix = _PREFIXES.get(hint or "", "") if self.options.include_type_hints else ""
        if isinstance(value, bool):
            return prefix + ("true" if value else "false")
        if isinstance(value, str):
            if TonLexer.GUID_PATTERN.fullmatch(value):
                return value
            if (
                self.options.use_multi_line_strings
                and "\n" in value
                and value.strip()
                and value.count("\n") + 1 >= self.options.multi_line_string_threshold
                and value == value.strip("\n")
                and all(not line.startswith(" ") for line in value.split("\n"))
            ):
                indent = (self.options.indentation or "") * level
                lines = [json.dumps(line, ensure_ascii=False)[1:-1] for line in value.split("\n")]
                newline = self.options.line_ending
                body = newline.join(indent + line for line in lines)
                return prefix + '"""' + newline + body + newline + indent + '"""'
            return prefix + self._quote(value)
        if hasattr(value, "isoformat"):
            return prefix + self._quote(value.isoformat())
        if isinstance(value, int):
            if hint == "hex":
                return hex(value)
            if hint == "binary":
                return bin(value)
            return prefix + str(value)
        if isinstance(value, float) and math.isfinite(value):
            return prefix + str(value)
        raise TonSerializationError(
            f"Unsupported or non-finite value of type {type(value).__name__}"
        )

    def _quote(self, value: str) -> str:
        quoted = json.dumps(value, ensure_ascii=False)
        if self.options.quote_style == "double":
            return quoted
        escaped = quoted[1:-1].replace('\\"', '"').replace("'", "\\'")
        return "'" + escaped + "'"

    def _key(self, name: str) -> str:
        if _KEY.fullmatch(name) and name.lower() not in _RESERVED:
            return name
        if self.options.legacy_format and self.options.include_type_hints and ":" in name:
            return name
        return self._quote(name)

    def _serialize_object(self, obj: Any, level: int) -> str:
        opening = "{"
        if isinstance(obj, TonObject) and obj.class_name:
            count = obj.instance_count
            if self.options.legacy_format:
                opening = obj.class_name + (f"({count})" if count is not None else "") + "{"
            else:
                opening += (
                    "("
                    + self._key(obj.class_name)
                    + (f":{count}" if count is not None else "")
                    + ")"
                )
        items = []
        keys = sorted(obj, key=str) if self.options.sort_properties else obj
        for key in keys:
            value = obj.get(key)
            if self._should_omit_value(value):
                continue
            items.append(
                self._key(str(key))
                + self.options.property_separator
                + self._serialize_value(value, level + 1)
            )
        if isinstance(obj, TonObject):
            items.extend(self._serialize_object(child, level + 1) for child in obj.children)
        separator = "," if self.options.legacy_format else ", "
        return self._collection(opening, items, "}", level, separator)

    def _collection(
        self, opening: str, items: List[str], closing: str, level: int, separator: str
    ) -> str:
        if not items:
            return opening + closing
        trailing = "," if self.options.trailing_commas else ""
        if self.options.format_style == TonFormatStyle.COMPACT:
            space = " " if opening.endswith(")") else ""
            return opening + space + separator.join(items) + trailing + closing
        newline = self.options.line_ending
        indent = self.options.indentation or ""
        delimiter = newline if self.options.legacy_format else "," + newline
        content = delimiter.join(indent * (level + 1) + item for item in items)
        return opening + newline + content + trailing + newline + indent * level + closing

    def _should_omit_value(self, value: Any) -> bool:
        if isinstance(value, TonValue):
            if value.type_hint == "undefined":
                return self.options.omit_undefined
            value = value.value
        if value is None:
            return self.options.omit_nulls
        return (
            self.options.omit_empty_collections
            and isinstance(value, (TonArray, list, TonObject, dict))
            and not value
        )
