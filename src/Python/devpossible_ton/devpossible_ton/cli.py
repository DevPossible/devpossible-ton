"""Command-line consumers of the public Python TON APIs."""

import argparse
import sys
from typing import List, Optional

from . import (
    TonParseError,
    TonParseOptions,
    TonSerializationError,
    parse_file,
    serialize,
    serialize_to_file,
)
from . import validate as validate_document


def validate(argv: Optional[List[str]] = None) -> int:
    """Check syntax, duplicate properties and embedded schemas."""
    parser = argparse.ArgumentParser(prog="ton-validate", description=validate.__doc__)
    parser.add_argument("file")
    args = parser.parse_args(argv)
    try:
        doc = parse_file(args.file, TonParseOptions(strict_mode=True))
        result = validate_document(doc)
    except (OSError, UnicodeError, TonParseError) as exc:
        print(exc, file=sys.stderr)
        return 1
    for error in result.errors:
        print(error, file=sys.stderr)
    return 0 if result.is_valid else 1


def format(argv: Optional[List[str]] = None) -> int:
    """Format TON to standard output or a named output file."""
    parser = argparse.ArgumentParser(prog="ton-format", description=format.__doc__)
    parser.add_argument("file")
    parser.add_argument("-o", "--output")
    args = parser.parse_args(argv)
    try:
        doc = parse_file(args.file, TonParseOptions(strict_mode=True))
        if args.output:
            serialize_to_file(doc, args.output)
        else:
            print(serialize(doc))
    except (OSError, UnicodeError, TonParseError, TonSerializationError) as exc:
        print(exc, file=sys.stderr)
        return 1
    return 0
