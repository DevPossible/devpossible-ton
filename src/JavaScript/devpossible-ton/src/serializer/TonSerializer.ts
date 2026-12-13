/**
 * TonSerializer - Serializer for TON format
 * Copyright (c) 2024 DevPossible, LLC
 */

import type { TonDocument } from '../models/TonDocument';
import { TonObject } from '../models/TonObject';
import { TonValue } from '../models/TonValue';
import { TonArray } from '../models/TonArray';
import { TonEnum } from '../models/TonEnum';
import { TonSerializeOptions, ITonSerializeOptions, TonFormatStyle } from './TonSerializeOptions';

// Re-export for convenience
export { TonSerializeOptions, TonFormatStyle };

export class TonSerializer {
  private defaultOptions: TonSerializeOptions;
  private readonly ancestors = new Set<object>();

  constructor(options?: TonSerializeOptions | ITonSerializeOptions) {
    // If options is a TonSerializeOptions instance, use it directly
    // Otherwise, create a new instance with the provided options
    if (options instanceof TonSerializeOptions) {
      this.defaultOptions = options;
    } else {
      this.defaultOptions = new TonSerializeOptions(options);
    }
  }

  /**
   * Get the effective options for a serialize call
   */
  private getOptions(options?: TonSerializeOptions | ITonSerializeOptions): TonSerializeOptions {
    if (options instanceof TonSerializeOptions) {
      return options;
    } else if (options) {
      return new TonSerializeOptions(options);
    }
    return this.defaultOptions;
  }

  /**
   * Serializes a TonDocument or object to TON format string
   * Matches C# signature: Serialize(object obj, TonSerializeOptions? options = null)
   */
  public serialize(obj: any, options?: TonSerializeOptions | ITonSerializeOptions): string {
    const opts = this.getOptions(options);

    // Temporarily set options for this serialize call
    const savedOptions = this.defaultOptions;
    this.defaultOptions = opts;

    try {
      if (typeof obj?.getRoot === 'function' && typeof obj?.setRoot === 'function') {
        return this._serializeDocument(obj);
      }
      return this.serializeRoot(obj);
    } finally {
      // Restore default options
      this.defaultOptions = savedOptions;
    }
  }

  /**
   * Serializes a TonDocument to string
   */
  public serializeDocument(doc: TonDocument, options?: TonSerializeOptions | ITonSerializeOptions): string {
    const savedOptions = this.defaultOptions;
    try {
      const opts = this.getOptions(options);
      this.defaultOptions = opts;
      return this._serializeDocument(doc);
    } finally {
      this.defaultOptions = savedOptions;
    }
  }

  private _serializeDocument(doc: TonDocument): string {
    return this.serializeRoot(doc.root, doc);
  }

  private serializeRoot(root: unknown, doc?: TonDocument): string {
    const parts: string[] = [];
    if (doc && this.defaultOptions.preserveComments) {
      for (const comment of doc.comments) parts.push(comment);
    }
    if (this.defaultOptions.includeHeader && this.defaultOptions.tonVersion) {
      const version = doc?.header?.tonVersion ?? this.defaultOptions.tonVersion;
      const fields = ["tonVersion = " + this.quoteString(String(version))];
      for (const [key, value] of Object.entries(doc?.header ?? {})) {
        if (key !== 'tonVersion') fields.push('@' + this.serializePropertyName(key) + ' = ' + this.serializeAnyValue(value, 0));
      }
      parts.push('#@ ' + fields.join(', '), '');
    }
    parts.push(this.serializeAnyValue(root, 0));
    if (doc?.schemaSource) parts.push(doc.schemaSource);
    return parts.join(this.defaultOptions.lineEnding || '\n');
  }

  private objectStart(obj: TonObject): string {
    if (!obj.className) return '{';
    const count = obj.instanceCount === undefined ? '' : '#' + obj.instanceCount;
    return '{(' + obj.className + count + ')';
  }

  /**
   * Serializes a TonObject to string
   */
  private serializeObject(obj: TonObject, indent: number): string {
    const props = obj.properties;

    if (!props.size) return this.objectStart(obj) + '}';

    // Sort properties if requested
    let keys = Array.from(props.keys());
    if (this.defaultOptions.sortProperties) {
      keys.sort();
    }

    // Filter out nulls/undefined if requested
    keys = keys.filter(key => {
      const value = props.get(key);
      const actualValue = value instanceof TonValue ? value.value : value;
      if (this.defaultOptions.omitNulls && actualValue === null) return false;
      if (this.defaultOptions.omitUndefined && actualValue === undefined) return false;
      return true;
    });

    // Format based on style
    if (this.defaultOptions.formatStyle === TonFormatStyle.Compact) {
      return this.serializeObjectCompact(obj, keys);
    } else {
      return this.serializeObjectPretty(obj, keys, indent);
    }
  }

  /**
   * Serializes an object in compact format
   */
  private serializeObjectCompact(obj: TonObject, keys: string[]): string {
    const separator = this.defaultOptions.propertySeparator || ' = ';
    const propParts = keys.map(key => {
      const value = obj.properties.get(key)!;
      const keyStr = this.serializePropertyName(key);
      const valueStr = this.serializeAnyValue(value, 0);
      return `${keyStr}${separator}${valueStr}`;
    });

    const joinStr = separator === ':' ? ',' : ', ';
    const space = obj.className && keys.length ? ' ' : '';
    return this.objectStart(obj) + space + propParts.join(joinStr) + '}';
  }

  /**
   * Serializes an object in pretty format
   */
  private serializeObjectPretty(obj: TonObject, keys: string[], indent: number): string {
    const indentStr = this.getIndentString(indent);
    const nextIndentStr = this.getIndentString(indent + 1);
    const parts: string[] = [];

    parts.push(this.objectStart(obj));

    const separator = this.defaultOptions.propertySeparator || ' = ';
    keys.forEach((key, index) => {
      const value = obj.properties.get(key)!;
      const keyStr = this.serializePropertyName(key);
      const valueStr = this.serializeAnyValue(value, indent + 1);
      // Add comma after each property except the last (unless trailingCommas is true)
      const isLast = index === keys.length - 1;
      const comma = (this.defaultOptions.trailingCommas || !isLast) ? ',' : '';
      parts.push(`${nextIndentStr}${keyStr}${separator}${valueStr}${comma}`);
    });

    parts.push(`${indentStr}}`);

    return parts.join(this.defaultOptions.lineEnding);
  }

  /**
   * Serializes a property name
   */
  private serializePropertyName(name: string): string {
    if (/^@?(true|false|null|undefined|enum|enumset)$/i.test(name)) {
      return this.quoteString(name);
    }
    // Check if it has a type annotation (name:type format)
    const typeAnnotationMatch = name.match(/^([a-zA-Z_][a-zA-Z0-9_]*):([a-zA-Z_][a-zA-Z0-9_]*)$/);
    if (this.defaultOptions.includeTypeHints && typeAnnotationMatch) {
      return name; // Return as-is for type annotations
    }

    // Check if it's a valid identifier
    if (/^@?[a-zA-Z_][a-zA-Z0-9_]*$/.test(name) || /^(0|[1-9][0-9]*)$/.test(name)) {
      return name;
    }
    // Otherwise quote it
    return this.quoteString(name);
  }

  /**
   * Serializes a TonArray to string
   */
  private serializeArray(arr: TonArray, indent: number): string {
    const items = arr.items;

    if (items.length === 0) {
      return '[]';
    }

    // In Pretty mode, format root-level arrays with indentation
    // Nested arrays stay inline
    if (this.defaultOptions.formatStyle === TonFormatStyle.Pretty && indent === 0) {
      const indentStr = this.getIndentString(indent);
      const nextIndentStr = this.getIndentString(indent + 1);
      const parts: string[] = [];

      parts.push('[');

      items.forEach((item, index) => {
        const valueStr = this.serializeAnyValue(item, indent + 1);
        // Add comma after each item except the last (unless trailingCommas is true)
        const isLast = index === items.length - 1;
        const comma = (this.defaultOptions.trailingCommas || !isLast) ? ',' : '';
        parts.push(`${nextIndentStr}${valueStr}${comma}`);
      });

      parts.push(`${indentStr}]`);

      return parts.join(this.defaultOptions.lineEnding);
    } else {
      // Nested arrays and compact mode: stay inline
      const itemStrs = items.map(item => this.serializeAnyValue(item, indent));
      // Use arraySeparator if specified, otherwise default based on format style
      const separator = this.defaultOptions.arraySeparator !== undefined
        ? this.defaultOptions.arraySeparator
        : (this.defaultOptions.formatStyle === TonFormatStyle.Compact ? ',' : ', ');
      return `[${itemStrs.join(separator)}]`;
    }
  }

  /**
   * Serializes any value
   */
  private serializeAnyValue(value: any, indent: number): string {
    if (!value || typeof value !== 'object') return this.serializePlainValue(value, indent);
    if (this.ancestors.has(value)) throw new TypeError('Circular reference in TON value');
    this.ancestors.add(value);
    try {
      return this.serializeModel(value, indent);
    } finally {
      this.ancestors.delete(value);
    }
  }

  private serializeModel(value: any, indent: number): string {
    if (value instanceof TonObject) {
      return this.serializeObject(value, indent);
    } else if (value instanceof TonArray) {
      return this.serializeArray(value, indent);
    } else if (value instanceof TonValue) {
      return this.serializeValue(value, indent);
    } else if (value instanceof TonEnum) {
      return this.serializeEnum(value);
    } else {
      return this.serializePlainValue(value, indent);
    }
  }

  /**
   * Serializes a TonValue
   */
  private serializeValue(value: TonValue, indent: number): string {
    if (value.typeHint === 'enum' || value.typeHint === 'enumSet') {
      return this.serializeEnum(new TonEnum(value.value));
    }

    let result = this.serializeAnyValue(value.value, indent);

    // Add type hint if requested and present
    if (this.defaultOptions.includeTypeHints && value.typeHint) {
      const hint = this.getTypeHintPrefix(value.typeHint);
      if (hint) {
        result = hint + result;
      }
    }

    return result;
  }

  /**
   * Serializes a TonEnum
   */
  private serializeEnum(enumValue: TonEnum): string {
    if (Array.isArray(enumValue.values)) {
      // EnumSet
      return '|' + enumValue.values.join('|') + '|';
    } else {
      // Single enum
      return '|' + enumValue.values + '|';
    }
  }

  /**
   * Serializes a plain JavaScript value
   */
  private serializePlainValue(value: any, indent: number): string {
    if (value === null) {
      return 'null';
    }
    if (value === undefined) {
      return 'undefined';
    }
    if (typeof value === 'boolean') {
      return value ? 'true' : 'false';
    }
    if (typeof value === 'number') {
      // Handle special numbers
      if (Number.isNaN(value)) return 'NaN';
      if (value === Infinity) return 'Infinity';
      if (value === -Infinity) return '-Infinity';

      // Check if it's an integer and within safe range
      if (Number.isInteger(value) && Math.abs(value) <= Number.MAX_SAFE_INTEGER) {
        return value.toString();
      }
      // Use exponential notation for very large/small numbers
      if (Math.abs(value) > Number.MAX_SAFE_INTEGER || (Math.abs(value) < 1e-6 && value !== 0)) {
        return value.toExponential();
      }
      return value.toString();
    }
    if (typeof value === 'string') {
      // Bare GUID syntax discards braces, so retain them in quoted string values.
      const guidPattern = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
      if (guidPattern.test(value)) {
        return value;
      }
      return this.quoteString(value);
    }
    if (value instanceof Date) {
      return this.quoteString(value.toISOString());
    }
    if (Array.isArray(value)) {
      // Convert to TonArray and serialize
      const tonArray = new TonArray();
      tonArray.items = value;
      return this.serializeArray(tonArray, indent);
    }
    if (typeof value === 'object') {
      // Convert to TonObject and serialize
      const tonObj = new TonObject();
      for (const [key, val] of Object.entries(value)) {
        tonObj.set(key, val);
      }
      return this.serializeObject(tonObj, indent);
    }

    return String(value);
  }

  /**
   * Quotes a string value
   */
  private quoteString(str: string): string {
    const quote = this.defaultOptions.quoteStyle === 'single' ? "'" : '"';
    const escaped = JSON.stringify(str).slice(1, -1);

    // Check if it's a multiline string
    if (this.defaultOptions.useMultiLineStrings && str.includes('\n') &&
        !Array.from(str).some(ch => ch < ' ' && ch !== '\n') &&
        !str.includes('"""') && !str.endsWith('"') && !/^\s|\n\s*$|[\\\r]/.test(str) &&
        this.defaultOptions.formatStyle === TonFormatStyle.Pretty) {
      // Use triple quotes for multiline
      return `"""${str}"""`;
    }

    const content = quote === "'" ? escaped.replace(/\\"/g, '"').replace(/'/g, "\\'") : escaped;
    return quote + content + quote;
  }

  /**
   * Gets the type hint prefix character
   */
  private getTypeHintPrefix(typeHint: string): string {
    switch (typeHint) {
      case 'string': return '$';
      case 'number': return '%';
      case 'boolean': return '&';
      case 'date': return '^';
      default: return '';
    }
  }

  /**
   * Gets the indentation string for a given level
   */
  private getIndentString(level: number): string {
    if (this.defaultOptions.formatStyle === TonFormatStyle.Compact) {
      return '';
    }
    return (this.defaultOptions.indentChar || ' ').repeat((this.defaultOptions.indentSize || 4) * level);
  }
}

// Static methods for convenience
export namespace TonSerializer {
  export function stringify(obj: any, options?: TonSerializeOptions): string {
    const serializer = new TonSerializer(options);
    return serializer.serialize(obj);
  }

  export function compact(obj: any): string {
    return stringify(obj, { formatStyle: TonFormatStyle.Compact });
  }

  export function pretty(obj: any): string {
    return stringify(obj, { formatStyle: TonFormatStyle.Pretty });
  }
}
