"""
TonValidator - Validator for TON format
Copyright (c) 2024 DevPossible, LLC
"""

from dataclasses import dataclass, field
from datetime import datetime
import json
import math
import re
from typing import Dict, List, Any, Set, Union, Optional
from urllib.parse import urlsplit

from ..lexer import TonLexer
from ..schema import TonSchemaCollection, TonSchemaDefinition, ValidationRuleType, TonPropertySchema
from ..models import TonDocument, TonObject, TonValue, TonArray
from ..errors import TonValidationError


@dataclass
class TonValidationResult:
    """Result of validation."""

    is_valid: bool
    errors: List[str] = field(default_factory=list)
    warnings: List[str] = field(default_factory=list)


class TonValidator:
    """Validator for TON format."""

    def validate(
        self,
        document: TonDocument,
        schema: Optional[Union[Dict[str, Any], TonSchemaDefinition, TonSchemaCollection]] = None,
    ) -> TonValidationResult:
        """Validate with an explicit schema or with the document's #! definitions."""
        result = TonValidationResult(is_valid=True)
        if schema is None:
            schema = document.schemas

        try:
            if isinstance(schema, TonSchemaCollection):
                if schema.schemas:
                    used: Set[str] = set()
                    self._validate_classes(document.root, schema, "", result, used)
                    if not used:
                        result.errors.append("No embedded schema matches this document")
            elif isinstance(schema, TonSchemaDefinition):
                self._validate_definition(document.root, schema, "", result)
            else:
                self._validate_value(document.root, schema, "", result)
        except TonValidationError as exc:
            result.errors.append(str(exc))
        except (RecursionError, TypeError, ValueError, re.error) as exc:
            result.errors.append(f"Invalid schema or value ({type(exc).__name__})")
        result.is_valid = not result.errors
        return result

    def _validate_classes(
        self,
        value: Any,
        schemas: TonSchemaCollection,
        path: str,
        result: TonValidationResult,
        used: Set[str],
    ) -> None:
        root_schema = schemas.get_schema("")
        if not path and root_schema:
            self._validate_definition(value, root_schema, path, result)
            used.add("")
        if isinstance(value, TonObject):
            class_schema = schemas.get_schema(value.class_name) if value.class_name else None
            if value.class_name and class_schema:
                self._validate_definition(value, class_schema, path, result)
                used.add(value.class_name)
            for key in value:
                child_path = f"{path}.{key}" if path else key
                self._validate_classes(value.get(key), schemas, child_path, result, used)
            for index, child in enumerate(value.children):
                self._validate_classes(child, schemas, f"{path}[{index}]", result, used)
        elif isinstance(value, TonArray):
            for i, item in enumerate(value.items):
                self._validate_classes(item, schemas, f"{path}[{i}]", result, used)

    def _validate_definition(
        self, value: Any, definition: TonSchemaDefinition, path: str, result: TonValidationResult
    ) -> None:
        for name, prop in definition.properties.items():
            self._validate_path(value, name.lstrip("/").split("/"), prop, path, result)

    def _validate_path(
        self,
        value: Any,
        parts: List[str],
        prop: TonPropertySchema,
        path: str,
        result: TonValidationResult,
    ) -> None:
        if not isinstance(value, (TonObject, dict)):
            result.errors.append(f"{path}: Expected object for {prop.path}")
            return
        keys = value if parts[0] == "*" else [parts[0]]
        for key in keys:
            child = value.get(key)
            child_path = f"{path}.{key}" if path else key
            if key not in value or (isinstance(child, TonValue) and child.type_hint == "undefined"):
                if prop.is_required:
                    result.errors.append(f"{child_path}: Missing required property '{key}'")
            elif len(parts) > 1:
                self._validate_path(child, parts[1:], prop, child_path, result)
            else:
                self._validate_value(child, self._rule_schema(prop), child_path, result)

    @staticmethod
    def _rule_schema(prop: TonPropertySchema) -> Dict[str, Any]:
        kind, _, item_type = prop.type.partition(":")
        schema: Dict[str, Any] = {"type": kind}
        if item_type:
            schema["items"] = {"type": item_type}
        numbers = ("number", "integer", "int", "float")
        fields = {
            ValidationRuleType.MIN_LENGTH: (("string",), ("minLength",)),
            ValidationRuleType.MAX_LENGTH: (("string",), ("maxLength",)),
            ValidationRuleType.MIN_COUNT: (("array",), ("minItems",)),
            ValidationRuleType.MAX_COUNT: (("array",), ("maxItems",)),
            ValidationRuleType.MIN: (numbers, ("minimum",)),
            ValidationRuleType.MAX: (numbers, ("maximum",)),
            ValidationRuleType.RANGE: (numbers, ("minimum", "maximum")),
            ValidationRuleType.FORMAT: (("string",), ("format",)),
            ValidationRuleType.PATTERN: (("string",), ("pattern",)),
        }
        for rule in prop.validations:
            parameters = rule.parameters or []
            if rule.rule_type in fields:
                types, keys = fields[rule.rule_type]
                if kind not in types or len(parameters) != len(keys):
                    raise TonValidationError("Invalid constraint for property type", prop.path)
                for key, value in zip(keys, parameters):
                    # All bounds apply, including overlapping range and min/max rules.
                    if key in schema:
                        if key.startswith("min"):
                            value = max(schema[key], value)
                        elif key.startswith("max"):
                            value = min(schema[key], value)
                        else:
                            raise TonValidationError("Duplicate validation rule", prop.path)
                    schema[key] = value
            elif rule.rule_type == ValidationRuleType.UNIQUE and kind == "array":
                schema["uniqueItems"] = True
            elif rule.rule_type not in (ValidationRuleType.REQUIRED, ValidationRuleType.NOT_NULL):
                raise TonValidationError("Unsupported validation rule", prop.path)
        return schema

    def _validate_value(
        self, value: Any, schema: Dict[str, Any], path: str, result: TonValidationResult
    ) -> None:
        """Validate a value against a schema."""
        if not isinstance(schema, dict):
            raise TonValidationError("Expected a schema object", path)
        schema_type = schema.get(
            "type", "object" if "properties" in schema or "required" in schema else None
        )

        if schema_type == "object":
            self._validate_object(value, schema, path, result)
        elif schema_type == "array":
            self._validate_array(value, schema, path, result)
        elif schema_type in ("string", "date", "guid"):
            if schema_type != "string":
                schema = dict(schema, format=schema_type)
            self._validate_string(value, schema, path, result)
        elif schema_type in ("number", "int", "integer", "float"):
            self._validate_number(value, schema, path, result)
        elif schema_type in ("boolean", "bool"):
            self._validate_boolean(value, schema, path, result)
        elif schema_type == "null":
            self._validate_null(value, schema, path, result)
        elif schema:
            result.errors.append(f"{path}: Unknown schema type {schema_type!r}")

    def _validate_object(
        self, value: Any, schema: Dict[str, Any], path: str, result: TonValidationResult
    ) -> None:
        """Validate an object."""
        if not isinstance(value, (TonObject, dict)):
            result.is_valid = False
            result.errors.append(f"{path}: Expected object, got {type(value).__name__}")
            return

        # Check required properties
        required = schema.get("required", [])
        for req_prop in required:
            item = value.get(req_prop)
            if req_prop not in value or (
                isinstance(item, TonValue) and item.type_hint == "undefined"
            ):
                result.is_valid = False
                result.errors.append(f"{path}: Missing required property '{req_prop}'")

        # Validate properties
        properties_schema = schema.get("properties", {})
        for key in value.keys():
            if key in properties_schema:
                prop_path = f"{path}.{key}" if path else key
                prop_value = value.get(key)
                self._validate_value(prop_value, properties_schema[key], prop_path, result)

    def _validate_array(
        self, value: Any, schema: Dict[str, Any], path: str, result: TonValidationResult
    ) -> None:
        """Validate an array."""
        if not isinstance(value, (TonArray, list)):
            result.is_valid = False
            result.errors.append(f"{path}: Expected array, got {type(value).__name__}")
            return

        # Check min/max items
        min_items = schema.get("minItems", schema.get("minCount"))
        max_items = schema.get("maxItems", schema.get("maxCount"))
        length = len(value)
        if schema.get("uniqueItems", schema.get("unique")):
            items = value.to_json() if isinstance(value, TonArray) else value
            if len({json.dumps(item, sort_keys=True) for item in items}) != length:
                result.errors.append(f"{path}: Array must contain unique values")

        if min_items is not None and length < min_items:
            result.is_valid = False
            result.errors.append(f"{path}: Array has {length} items, minimum is {min_items}")

        if max_items is not None and length > max_items:
            result.is_valid = False
            result.errors.append(f"{path}: Array has {length} items, maximum is {max_items}")

        # Validate items
        items_schema = schema.get("items")
        if items_schema:
            for i in range(length):
                item_path = f"{path}[{i}]"
                item_value = value.get(i) if isinstance(value, TonArray) else value[i]
                self._validate_value(item_value, items_schema, item_path, result)

    def _validate_string(
        self, value: Any, schema: Dict[str, Any], path: str, result: TonValidationResult
    ) -> None:
        """Validate a string."""
        actual_value = value.value if isinstance(value, TonValue) else value

        if not isinstance(actual_value, str):
            result.is_valid = False
            result.errors.append(f"{path}: Expected string, got {type(actual_value).__name__}")
            return

        # Check enum constraint
        enum_values = schema.get("enum")
        if enum_values is not None and actual_value not in enum_values:
            result.is_valid = False
            result.errors.append(f'{path}: Value "{actual_value}" is not in enum {enum_values}')
            return

        if "pattern" in schema and not re.search(schema["pattern"], actual_value):
            result.errors.append(f"{path}: Value does not match required pattern")
        fmt = schema.get("format")
        if fmt and not self._matches_format(actual_value, fmt):
            result.errors.append(f"{path}: Invalid {fmt} format")

        # Check min/max length
        min_length = schema.get("minLength")
        max_length = schema.get("maxLength")

        if min_length is not None and len(actual_value) < min_length:
            result.is_valid = False
            result.errors.append(
                f"{path}: String length {len(actual_value)} is less than minimum {min_length}"
            )

        if max_length is not None and len(actual_value) > max_length:
            result.is_valid = False
            result.errors.append(
                f"{path}: String length {len(actual_value)} exceeds maximum {max_length}"
            )

    @staticmethod
    def _matches_format(value: str, fmt: str) -> bool:
        if fmt == "email":
            return re.fullmatch(r"[^@\s]+@[^@\s]+\.[^@\s]+", value) is not None
        if fmt == "url":
            parts = urlsplit(value)
            return (
                parts.scheme in ("http", "https")
                and bool(parts.hostname)
                and not re.search(r"\s", value)
            )
        if fmt == "guid":
            return TonLexer.GUID_PATTERN.fullmatch(value) is not None
        if fmt in ("date", "datetime"):
            try:
                datetime.fromisoformat(value.replace("Z", "+00:00"))
                return True
            except ValueError:
                return False
        return False

    def _validate_number(
        self, value: Any, schema: Dict[str, Any], path: str, result: TonValidationResult
    ) -> None:
        """Validate a number."""
        actual_value = value.get_value() if isinstance(value, TonValue) else value

        if isinstance(actual_value, bool) or not isinstance(actual_value, (int, float)):
            result.is_valid = False
            result.errors.append(f"{path}: Expected number, got {type(actual_value).__name__}")
            return

        # Check min/max
        if schema.get("type") in ("int", "integer") and not isinstance(actual_value, int):
            result.errors.append(f"{path}: Expected integer")
            return
        if isinstance(actual_value, float) and not math.isfinite(actual_value):
            result.errors.append(f"{path}: Expected finite number")
            return
        minimum = schema.get("minimum", schema.get("min"))
        maximum = schema.get("maximum", schema.get("max"))

        if minimum is not None and actual_value < minimum:
            result.is_valid = False
            result.errors.append(f"{path}: Value {actual_value} is less than minimum {minimum}")

        if maximum is not None and actual_value > maximum:
            result.is_valid = False
            result.errors.append(f"{path}: Value {actual_value} exceeds maximum {maximum}")

    def _validate_boolean(
        self, value: Any, schema: Dict[str, Any], path: str, result: TonValidationResult
    ) -> None:
        """Validate a boolean."""
        actual_value = value.get_value() if isinstance(value, TonValue) else value

        if not isinstance(actual_value, bool):
            result.is_valid = False
            result.errors.append(f"{path}: Expected boolean, got {type(actual_value).__name__}")

    def _validate_null(
        self, value: Any, schema: Dict[str, Any], path: str, result: TonValidationResult
    ) -> None:
        """Validate null."""
        actual_value = value.get_value() if isinstance(value, TonValue) else value

        if actual_value is not None:
            result.is_valid = False
            result.errors.append(f"{path}: Expected null, got {type(actual_value).__name__}")
