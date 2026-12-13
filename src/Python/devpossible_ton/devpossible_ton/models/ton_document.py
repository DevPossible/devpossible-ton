"""
TonDocument - Root document model
Copyright (c) 2024 DevPossible, LLC
"""

from typing import Optional, Any, Dict, List
import json

from ..schema import TonSchemaCollection
from ..errors import TonParseError
from .ton_object import TonObject
from .ton_array import TonArray
from .ton_value import TonValue


class TonJSONEncoder(json.JSONEncoder):
    """Custom JSON encoder for TON types."""

    def default(self, obj: Any) -> Any:
        if hasattr(obj, "to_json"):
            return obj.to_json()
        elif hasattr(obj, "get_value"):
            return obj.get_value()
        elif hasattr(obj, "to_array"):
            return obj.to_array()
        return super().default(obj)


class TonDocument:
    """Root document for TON format."""

    def __init__(self, root: Any = None):
        self.root = root if root is not None else {}
        self.comments: List[str] = []
        self.header: Dict[str, str] = {}
        self.errors: List[TonParseError] = []
        self.schemas = TonSchemaCollection()

    def has_errors(self) -> bool:
        """Whether partial parsing recovered from any syntax errors."""
        return bool(self.errors)

    def get_root(self) -> Any:
        """Get root value."""
        return self.root

    def set_root(self, root: Any) -> None:
        """Set the root element."""
        self.root = root

    @staticmethod
    def from_object(obj: Any) -> "TonDocument":
        """Create a TonDocument from an object."""
        return TonDocument(TonValue(None) if obj is None else obj)

    def is_object(self) -> bool:
        """Check if root is an object."""
        return isinstance(self.root, TonObject)

    def is_array(self) -> bool:
        """Check if root is an array."""
        return isinstance(self.root, TonArray)

    def is_value(self) -> bool:
        """Check if root is a value."""
        return isinstance(self.root, TonValue)

    def as_object(self) -> Optional["TonObject"]:
        """Get root as object."""
        return self.root if isinstance(self.root, TonObject) else None

    def as_array(self) -> Optional["TonArray"]:
        """Get root as array."""
        return self.root if isinstance(self.root, TonArray) else None

    def as_value(self) -> Optional["TonValue"]:
        """Get root as value."""
        return self.root if isinstance(self.root, TonValue) else None

    def to_json(self) -> Any:
        """Convert to JSON-serializable object."""
        if hasattr(self.root, "to_json"):
            return self.root.to_json()
        elif hasattr(self.root, "get_value"):
            return self.root.get_value()
        return self.root

    def __str__(self) -> str:
        """String representation - serializes to TON format using default options."""
        from ..serializer.ton_serializer import TonSerializer

        serializer = TonSerializer()
        return serializer.serialize(self)
