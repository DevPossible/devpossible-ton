/**
 * TonFormatter - Code formatter for TON format
 * Copyright (c) 2024 DevPossible, LLC
 */

import { TonParser } from '../parser/TonParser';
import { TonSerializer } from '../serializer/TonSerializer';
import { TonSerializeOptions, TonFormatStyle } from '../serializer/TonSerializeOptions';

// Re-export TonFormatStyle for convenience
export { TonFormatStyle };

export interface TonFormatterOptions {
  style?: TonFormatStyle;
  indentSize?: number;
  indentChar?: string;
  sortProperties?: boolean;
  preserveComments?: boolean;
  trailingCommas?: boolean;
  quoteStyle?: 'single' | 'double';
  lineEnding?: string;
  maxLineLength?: number;
}

export class TonFormatter {
  private options: TonFormatterOptions;

  constructor(options?: TonFormatterOptions) {
    this.options = {
      style: TonFormatStyle.Pretty,
      indentSize: 4,
      indentChar: ' ',
      sortProperties: false,
      preserveComments: true,
      trailingCommas: false,
      quoteStyle: 'single',
      lineEnding: '\n',
      maxLineLength: 80,
      ...options
    };
  }

  /**
   * Formats TON content
   */
  public format(content: string): string {
    // Parse the content
    const parser = new TonParser();
    const document = parser.parse(content);

    const serializeOptions: TonSerializeOptions = {
      formatStyle: this.options.style,
      indentSize: this.options.indentSize,
      indentChar: this.options.indentChar,
      sortProperties: this.options.sortProperties,
      preserveComments: this.options.preserveComments,
      trailingCommas: this.options.trailingCommas,
      quoteStyle: this.options.quoteStyle,
      lineEnding: this.options.lineEnding,
      includeHeader: this.options.style === TonFormatStyle.Pretty, // Header only for Pretty
      tonVersion: this.options.style === TonFormatStyle.Pretty ? '1' : undefined,
      includeTypeHints: true,
      omitNulls: false,
      omitUndefined: false,
      propertySeparator: ' = ', // Formatter always uses ' = ' separator
      arraySeparator: ', ' // Formatter always uses spaces in arrays for readability
    };

    const serializer = new TonSerializer(serializeOptions);
    return serializer.serialize(document);
  }

  /**
   * Validates that the formatted content is equivalent to original
   */
  public validate(original: string, formatted: string): boolean {
    try {
      const parser = new TonParser();
      const originalDoc = parser.parse(original);
      const formattedDoc = parser.parse(formatted);

      // Compare the JSON representations
      const originalJson = JSON.stringify(originalDoc.toJSON());
      const formattedJson = JSON.stringify(formattedDoc.toJSON());

      return originalJson === formattedJson;
    } catch (error) {
      return false;
    }
  }
}

/**
 * Static helper functions
 */
export namespace TonFormatter {
  /**
   * Format TON content with specified style
   */
  export function formatString(content: string, style?: TonFormatStyle): string {
    const formatter = new TonFormatter({
      style: style || TonFormatStyle.Pretty
    });
    return formatter.format(content);
  }

  /**
   * Format TON content with default pretty style
   */
  export function pretty(content: string): string {
    const formatter = new TonFormatter({
      style: TonFormatStyle.Pretty
    });
    return formatter.format(content);
  }

  /**
   * Format TON content with compact style
   */
  export function compact(content: string): string {
    const formatter = new TonFormatter({
      style: TonFormatStyle.Compact
    });
    return formatter.format(content);
  }

  /**
   * Format and sort properties alphabetically
   */
  export function sorted(content: string): string {
    const formatter = new TonFormatter({
      style: TonFormatStyle.Pretty,
      sortProperties: true
    });
    return formatter.format(content);
  }
}
