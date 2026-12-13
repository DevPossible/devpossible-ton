"""
TonFormatter - Code formatter for TON format
Copyright (c) 2024 DevPossible, LLC
"""

import asyncio
from typing import Optional
from ..parser import TonParser
from ..serializer import TonSerializer
from ..serializer.ton_serialize_options import TonSerializeOptions, TonFormatStyle


class TonFormatter:
    """Formatter for TON format"""

    def __init__(self, options: Optional[TonSerializeOptions] = None):
        self.options = options or TonSerializeOptions.pretty()

    def format(self, content: str) -> str:
        """Formats TON content"""
        parser = TonParser()
        document = parser.parse(content)

        serializer = TonSerializer(self.options)
        return serializer.serialize(document)

    def validate(self, original: str, formatted: str) -> bool:
        """Validates that the formatted content is equivalent to original"""
        try:
            parser = TonParser()
            original_doc = parser.parse(original)
            formatted_doc = parser.parse(formatted)

            # A JSON projection omits comments, schemas, headers and typed values.
            options = TonSerializeOptions.compact()
            options.sort_properties = True
            serializer = TonSerializer(options)
            return serializer.serialize(original_doc) == serializer.serialize(formatted_doc)
        except Exception:
            return False

    @staticmethod
    def format_string(content: str, style: TonFormatStyle = TonFormatStyle.PRETTY) -> str:
        """Format TON content with specified style"""
        if style == TonFormatStyle.COMPACT:
            options = TonSerializeOptions.compact()
        else:
            options = TonSerializeOptions.pretty()

        formatter = TonFormatter(options)
        return formatter.format(content)

    @staticmethod
    async def format_string_async(
        content: str, style: TonFormatStyle = TonFormatStyle.PRETTY
    ) -> str:
        """Format TON content with specified style asynchronously"""
        return await asyncio.get_running_loop().run_in_executor(
            None, TonFormatter.format_string, content, style
        )

    @staticmethod
    def format_file(file_path: str, style: TonFormatStyle = TonFormatStyle.PRETTY) -> str:
        """Formats a TON file using the specified style"""
        if not file_path:
            raise ValueError("file_path cannot be None or empty")

        import os

        if not os.path.exists(file_path):
            raise FileNotFoundError(f"File not found: {file_path}")

        with open(file_path, "r", encoding="utf-8") as f:
            content = f.read()

        return TonFormatter.format_string(content, style)

    @staticmethod
    async def format_file_async(
        file_path: str, style: TonFormatStyle = TonFormatStyle.PRETTY
    ) -> str:
        """Formats a TON file using the specified style asynchronously"""
        return await asyncio.get_running_loop().run_in_executor(
            None, TonFormatter.format_file, file_path, style
        )

    @staticmethod
    def format_file_in_place(file_path: str, style: TonFormatStyle = TonFormatStyle.PRETTY) -> None:
        """Formats a TON file in place using the specified style"""
        formatted_content = TonFormatter.format_file(file_path, style)

        with open(file_path, "w", encoding="utf-8") as f:
            f.write(formatted_content)

    @staticmethod
    async def format_file_in_place_async(
        file_path: str, style: TonFormatStyle = TonFormatStyle.PRETTY
    ) -> None:
        """Formats a TON file in place using the specified style asynchronously"""
        return await asyncio.get_running_loop().run_in_executor(
            None, TonFormatter.format_file_in_place, file_path, style
        )

    @staticmethod
    def format_file_to_file(
        input_file_path: str, output_file_path: str, style: TonFormatStyle = TonFormatStyle.PRETTY
    ) -> None:
        """Formats TON content to a new file using the specified style"""
        if not input_file_path:
            raise ValueError("input_file_path cannot be None or empty")
        if not output_file_path:
            raise ValueError("output_file_path cannot be None or empty")

        formatted_content = TonFormatter.format_file(input_file_path, style)

        with open(output_file_path, "w", encoding="utf-8") as f:
            f.write(formatted_content)

    @staticmethod
    async def format_file_to_file_async(
        input_file_path: str, output_file_path: str, style: TonFormatStyle = TonFormatStyle.PRETTY
    ) -> None:
        """Formats TON content to a new file using the specified style asynchronously"""
        return await asyncio.get_running_loop().run_in_executor(
            None, TonFormatter.format_file_to_file, input_file_path, output_file_path, style
        )

    @staticmethod
    def pretty(content: str) -> str:
        """Format TON content with pretty style"""
        return TonFormatter.format_string(content, TonFormatStyle.PRETTY)

    @staticmethod
    def compact(content: str) -> str:
        """Format TON content with compact style"""
        return TonFormatter.format_string(content, TonFormatStyle.COMPACT)

    @staticmethod
    def sorted(content: str) -> str:
        """Format and sort properties alphabetically"""
        options = TonSerializeOptions.pretty()
        options.sort_properties = True

        formatter = TonFormatter(options)
        return formatter.format(content)
