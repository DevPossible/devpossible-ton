/**
 * DevPossible.Ton - JavaScript/TypeScript Library
 * Copyright (c) 2024 DevPossible, LLC. All rights reserved.
 * Author: DevPossible, LLC <support@devpossible.com>
 * Website: https://tonspec.com
 */

// Export lexer
export { TonLexer, Token, TokenType, SpannedToken, LexicalError, TolerantTokens } from './lexer/TonLexer';

// Export the syntax tree and layout-only formatter for editor tooling
export * from './syntax/TonSyntaxTree';
export { formatPreserving, PreservingFormatOptions } from './syntax/formatPreserving';

// Export parser
export { TonParser } from './parser/TonParser';
export { TonParseOptions } from './parser/TonParseOptions';

// Export models
export { TonDocument } from './models/TonDocument';
export { TonObject } from './models/TonObject';
export { TonValue } from './models/TonValue';
export { TonArray } from './models/TonArray';
export { TonEnum } from './models/TonEnum';

// Export serializer
export { TonSerializer } from './serializer/TonSerializer';
export { TonSerializeOptions, TonFormatStyle } from './serializer/TonSerializeOptions';

// Export validator
export { TonValidator, ValidationResult, ValidationError, SchemaRule, TonSchema, SchemaRules } from './validator/TonValidator';

export { TonSchemaCollection } from './schema/TonSchemaCollection';
export { TonSchemaDefinition, TonPropertySchema, TonValidationRule, ValidationRuleType } from './schema/TonSchema';
export { TonEnumDefinition } from './schema/TonEnumDefinition';
export { TonEnumSet } from './models/TonEnumSet';
export { TonValueType } from './models/TonValue';

// Export formatter
export { TonFormatter, TonFormatterOptions } from './formatter/TonFormatter';

// Export errors
export { TonParseError } from './errors/TonParseError';

// Convenience functions
import { TonParser, TonParseOptions } from './parser/TonParser';
import { TonSerializer } from './serializer/TonSerializer';
import { TonFormatStyle } from './serializer/TonSerializeOptions';
import { TonValidator } from './validator/TonValidator';
import { TonFormatter } from './formatter/TonFormatter';
import { TonDocument } from './models/TonDocument';
import { TonObject } from './models/TonObject';
import { TonArray } from './models/TonArray';
import { TonValue } from './models/TonValue';
import { TonEnum } from './models/TonEnum';

// Keep document trivia off enumerable application data. JSON copies intentionally lose it.
const metadata = new WeakMap<object, Pick<TonDocument, 'comments' | 'schemaSource' | 'header'> & {
  className?: string;
  instanceCount?: number;
}>();

/** Parse a TON string into plain JavaScript data. */
export function parse(input: string, options?: TonParseOptions): any {
  const doc = new TonParser(options).parse(input);
  const value = doc.toJSON();
  const root = doc.asObject();
  if (value && typeof value === 'object' && (doc.comments.length || doc.header || doc.schemaSource || root?.className)) {
    metadata.set(value, {
      comments: doc.comments, header: doc.header, schemaSource: doc.schemaSource,
      className: root?.className, instanceCount: root?.instanceCount
    });
  }
  return value;
}

/**
 * Stringify an object to TON format
 */
export function stringify(obj: any, pretty: boolean = true): string {
  const serializer = new TonSerializer({
    formatStyle: pretty ? TonFormatStyle.Pretty : TonFormatStyle.Compact
  });
  const info = metadata.get(obj);
  if (!info) return serializer.serialize(obj);

  const doc = TonDocument.fromObject(obj);
  doc.comments = info.comments;
  doc.schemaSource = info.schemaSource;
  doc.header = info.header;
  if (info.className) {
    doc.rootObject.className = info.className;
    doc.rootObject.instanceCount = info.instanceCount;
    doc.rootObject.delete('_className');
    if (info.instanceCount !== undefined) doc.rootObject.delete('_instanceId');
  }
  return serializer.serializeDocument(doc);
}

// Default export
export default {
  parse,
  stringify,
  TonParser,
  TonSerializer,
  TonValidator,
  TonFormatter,
  TonDocument,
  TonObject,
  TonArray,
  TonValue,
  TonEnum
};
