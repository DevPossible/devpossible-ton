/**
 * TonValidator - Schema validation for TON format
 * Copyright (c) 2024 DevPossible, LLC
 */

import { TonDocument } from '../models/TonDocument';
import { TonObject } from '../models/TonObject';
import { TonValue } from '../models/TonValue';
import { TonArray } from '../models/TonArray';
import { TonSchemaCollection } from '../schema/TonSchemaCollection';
import { ValidationRuleType } from '../schema/TonSchema';

const uuidPattern = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export interface ValidationResult {
  valid: boolean;
  isValid: boolean; // Alias for valid
  errors: ValidationError[];
}

export interface ValidationError {
  path: string;
  message: string;
  value?: any;
  rule?: string;
}

export interface SchemaRule {
  type?: string | string[];
  required?: boolean | string[]; // Can be boolean for individual properties or array for object
  minLength?: number;
  maxLength?: number;
  minItems?: number; // Alias for minLength for arrays
  maxItems?: number; // Alias for maxLength for arrays
  min?: number;
  max?: number;
  minimum?: number; // Alias for min
  maximum?: number; // Alias for max
  pattern?: string | RegExp;
  enum?: any[];
  values?: any[]; // Alias for enum (used with type: 'enum')
  default?: any;
  properties?: { [key: string]: SchemaRule };
  items?: SchemaRule;
  custom?: (value: any, path: string) => ValidationError | null;
}

export interface TonSchema {
  [path: string]: SchemaRule;
}

export class TonValidator {
  private errors: ValidationError[] = [];

  constructor(private readonly schema?: TonSchema | SchemaRule | TonSchemaCollection) {}

  /** An explicit schema takes precedence over declarations in the document. */
  public validate(obj: any, schema = this.schema): ValidationResult {
    this.errors = [];
    const target = obj instanceof TonDocument ? obj.root : obj;
    if (obj instanceof TonDocument) schema ??= obj.schemas;

    if (schema instanceof TonSchemaCollection) {
      this.validateWithSchemaCollection(target, schema);
    } else if (schema && (schema.type || schema.properties || schema.required)) {
      this.validateValue(target, '', schema as SchemaRule);
    } else if (schema) {
      for (const [path, rule] of Object.entries(schema as TonSchema)) {
        this.validatePath(target, path, rule);
      }
    }

    const isValid = this.errors.length === 0;
    return {
      valid: isValid,
      isValid: isValid, // Alias for valid
      errors: [...this.errors]
    };
  }

  /**
   * Validates using TonSchemaCollection with className matching
   */
  private validateWithSchemaCollection(obj: any, schemas: TonSchemaCollection): void {
    const className = obj instanceof TonObject ? obj.className : this.getProperty(obj, '_className');
    const definition = schemas.getSchema(className ?? '') ?? schemas.getSchema('');
    for (const [path, property] of Object.entries(definition?.properties ?? {})) {
      const [type, subtype] = property.type?.split(':') ?? [];
      let rule: SchemaRule = { ...property, type };
      const constraints = property.getValidations();
      for (const constraint of constraints) {
        switch (constraint.type) {
          case ValidationRuleType.Required: rule.required = true; break;
          case ValidationRuleType.Type: rule.type = constraint.value; break;
          case ValidationRuleType.MinLength: rule.minLength = constraint.value; break;
          case ValidationRuleType.MaxLength: rule.maxLength = constraint.value; break;
          case ValidationRuleType.Minimum: rule.minimum = constraint.value; break;
          case ValidationRuleType.Maximum: rule.maximum = constraint.value; break;
          case ValidationRuleType.Pattern: rule.pattern = constraint.value; break;
          case ValidationRuleType.Enum: rule.enum = constraint.value; break;
        }
      }
      if (type === 'array' && subtype) {
        const { required, ...item } = rule;
        rule = { type, required, items: { ...item, type: subtype } };
      } else {
        if ((type === 'enum' || type === 'enumSet') && subtype) {
          const values = schemas.getEnum(subtype)?.values;
          if (!values) {
            this.addError(path, 'Unknown enum ' + subtype, undefined, 'enum');
            continue;
          }
          if (type === 'enumSet') {
            rule.type = 'array';
            rule.items = { enum: values };
          } else {
            rule.enum = values;
          }
        }
      }
      for (const [location, value] of this.schemaMatches(obj, path)) {
        this.validateValue(value, location, rule);
        const array = value instanceof TonArray ? value.items : Array.isArray(value) ? value : undefined;
        for (const constraint of constraints) this.applyValidationRule(location, value, constraint, array);
      }
    }
  }

  /** Expand wildcard components without reinterpreting object keys as paths. */
  private *schemaMatches(obj: any, path: string, base = ''): Generator<[string, any]> {
    const wildcard = path.indexOf('/*/');
    if (wildcard < 0) {
      yield [base + path, this.getValueAtPath(obj, path)];
      return;
    }
    const prefix = path.slice(0, wildcard);
    const container = this.getValueAtPath(obj, prefix);
    if (container == null) {
      yield [base + prefix || '/', undefined];
      return;
    }
    if (typeof container !== 'object') {
      this.addError(base + prefix || '/', 'Expected object or array at wildcard', container, 'type');
      return;
    }
    const keys = container instanceof TonObject ? container.keys()
      : Object.keys(container instanceof TonArray ? container.items : container);
    const suffix = path.slice(wildcard + 2);
    for (const key of keys) {
      const child = this.getProperty(container, key);
      yield* this.schemaMatches(child, suffix, base + prefix + '/' + key);
    }
  }

  /**
   * Applies a custom validation rule
   */
  private applyValidationRule(path: string, value: any, rule: any, arr?: any[]): void {
    switch (rule.type) {
      case ValidationRuleType.MinCount:
        if (arr && arr.length < rule.value) {
          this.addError(
            path,
            `Array must have at least ${rule.value} elements, but has ${arr.length}`,
            value,
            'minCount'
          );
        }
        break;

      case ValidationRuleType.MaxCount:
        if (arr && arr.length > rule.value) {
          this.addError(
            path,
            `Array must have at most ${rule.value} elements, but has ${arr.length}`,
            value,
            'maxCount'
          );
        }
        break;

      case ValidationRuleType.NonEmpty:
        if (arr && arr.length === 0) {
          this.addError(
            path,
            'Array must not be empty',
            value,
            'nonEmpty'
          );
        }
        break;

      case ValidationRuleType.Unique:
        if (arr) {
          const seen = new Set();
          const duplicates = new Set();
          for (const item of arr) {
            const itemValue = item instanceof TonValue ? item.value : item;
            const key = JSON.stringify(itemValue);
            if (seen.has(key)) {
              duplicates.add(itemValue);
            }
            seen.add(key);
          }
          if (duplicates.size > 0) {
            this.addError(
              path,
              'Array must contain only unique elements',
              value,
              'unique'
            );
          }
        }
        break;

      case ValidationRuleType.Sorted:
        if (arr && arr.length > 1) {
          for (let i = 0; i < arr.length - 1; i++) {
            const current = arr[i] instanceof TonValue ? arr[i].value : arr[i];
            const next = arr[i + 1] instanceof TonValue ? arr[i + 1].value : arr[i + 1];
            if (current > next) {
              this.addError(
                path,
                'Array must be sorted in ascending order',
                value,
                'sorted'
              );
              break;
            }
          }
        }
        break;
    }
  }

  /**
   * Validates a specific path against a rule
   */
  private validatePath(obj: any, path: string, rule: SchemaRule): void {
    let value = this.getValueAtPath(obj, path);
    if (value == null && rule.default !== undefined) {
      value = rule.default;
      this.setValueAtPath(obj, path, value);
    }
    this.validateValue(value, path, rule);
  }

  private matchesType(type: string, value: any, actual: string): boolean {
    switch (type) {
      case 'int':
      case 'integer': return Number.isInteger(value);
      case 'float':
      case 'double': return actual === 'number';
      case 'bool': return actual === 'boolean';
      case 'enum':
      case 'str': return actual === 'string';
      case 'guid': return actual === 'string' && uuidPattern.test(value);
      case 'date': return actual === 'date' || (actual === 'string' && !Number.isNaN(Date.parse(value)));
      default: return type === actual;
    }
  }

  /**
   * Validates a value directly against a rule (object-style validation)
   */
  private validateValue(value: any, path: string, rule: SchemaRule): void {
    const actualValue = value instanceof TonValue ? value.value : value;

    // Check required
    if (rule.required && (actualValue === undefined || actualValue === null)) {
      this.addError(path || 'root', `Missing required property: ${path}`, actualValue, 'required');
      return;
    }

    // Skip if null/undefined and not required
    if (actualValue === undefined || actualValue === null) {
      return;
    }

    // Type validation
    if (rule.type) {
      const types = Array.isArray(rule.type) ? rule.type : [rule.type];
      const actualType = this.getValueType(actualValue);

      if (!types.some(type => this.matchesType(type, actualValue, actualType))) {
        const reason = path.startsWith('/') ? 'Type mismatch: ' : path + ': ';
        this.addError(path || 'root', reason + 'Expected ' + types.join(' or ') + ', got ' + actualType, actualValue, 'type');
        return;
      }
    }

    // String validations
    if (typeof actualValue === 'string') {
      if (rule.minLength !== undefined && actualValue.length < rule.minLength) {
        this.addError(path, `String length ${actualValue.length} is less than minimum ${rule.minLength}`, actualValue, 'minLength');
      }
      if (rule.maxLength !== undefined && actualValue.length > rule.maxLength) {
        this.addError(path, `String length ${actualValue.length} exceeds maximum ${rule.maxLength}`, actualValue, 'maxLength');
      }
      if (rule.pattern) {
        const regex = new RegExp(rule.pattern);
        if (!regex.test(actualValue)) {
          this.addError(path, `String does not match pattern`, actualValue, 'pattern');
        }
      }
    }

    // Number validations
    if (typeof actualValue === 'number') {
      const minValue = rule.minimum !== undefined ? rule.minimum : rule.min;
      const maxValue = rule.maximum !== undefined ? rule.maximum : rule.max;

      if (minValue !== undefined && actualValue < minValue) {
        this.addError(path, `Value ${actualValue} is less than minimum ${minValue}`, actualValue, 'min');
      }
      if (maxValue !== undefined && actualValue > maxValue) {
        this.addError(path, `Value ${actualValue} exceeds maximum ${maxValue}`, actualValue, 'max');
      }
    }

    // Enum validation (check both 'enum' and 'values' properties)
    const enumValues = rule.enum || rule.values;
    if (enumValues && !enumValues.includes(actualValue)) {
      const valueStr = typeof actualValue === 'string' ? `"${actualValue}"` : actualValue;
      this.addError(path, `Value ${valueStr} is not in enum`, actualValue, 'enum');
    }

    // Object property validation
    if ((rule.properties || Array.isArray(rule.required)) && this.getValueType(actualValue) === 'object') {
      const obj = actualValue;

      // Check required properties array
      if (Array.isArray(rule.required)) {
        for (const requiredProp of rule.required) {
          const propValue = this.getProperty(obj, requiredProp);
          if (propValue === undefined || propValue === null) {
            this.addError(path || 'root', `Missing required property: ${requiredProp}`, actualValue, 'required');
          }
        }
      }

      for (const [propName, propRule] of Object.entries(rule.properties ?? {})) {
        const propValue = this.getProperty(obj, propName);
        const propPath = path ? `${path}.${propName}` : propName;
        this.validateValue(propValue, propPath, propRule);
      }
    }

    // Array validations
    if (Array.isArray(actualValue) || actualValue instanceof TonArray) {
      const arr = actualValue instanceof TonArray ? actualValue.items : actualValue;
      const minLen = rule.minItems !== undefined ? rule.minItems : rule.minLength;
      const maxLen = rule.maxItems !== undefined ? rule.maxItems : rule.maxLength;

      if (minLen !== undefined && arr.length < minLen) {
        this.addError(path, `Array length ${arr.length} is less than minimum ${minLen}`, actualValue, 'minLength');
      }
      if (maxLen !== undefined && arr.length > maxLen) {
        this.addError(path, `Array length ${arr.length} exceeds maximum ${maxLen}`, actualValue, 'maxLength');
      }
      if (rule.items) {
        arr.forEach((item: any, index: number) => {
          this.validateValue(item, `${path}[${index}]`, rule.items!);
        });
      }
    }

    // Custom validation
    if (rule.custom) {
      const error = rule.custom(actualValue, path);
      if (error) {
        this.errors.push(error);
      }
    }
  }

  /**
   * Gets a value at a specific path
   */
  private getValueAtPath(obj: any, path: string): any {
    // Handle root path
    if (path === '/' || path === '') {
      return obj;
    }

    // Parse path segments
    const segments = path.split('/').filter(s => s);
    let current = obj;

    for (const segment of segments) {
      if (current === null || current === undefined) {
        return undefined;
      }

      // Handle array indices
      const arrayMatch = segment.match(/^(.+)\[(\d+)\]$/);
      if (arrayMatch) {
        const propName = arrayMatch[1];
        const index = parseInt(arrayMatch[2]);
        current = this.getProperty(current, propName);
        if (Array.isArray(current) || current instanceof TonArray) {
          current = current instanceof TonArray ? current.items[index] : current[index];
        } else {
          return undefined;
        }
      } else {
        current = this.getProperty(current, segment);
      }
    }

    return current instanceof TonValue ? current.value : current;
  }

  /**
   * Sets a value at a specific path
   */
  private setValueAtPath(obj: any, path: string, value: any): void {
    const segments = path.split('/').filter(s => s);
    if (segments.length === 0) return;

    let current = obj;
    for (let i = 0; i < segments.length - 1; i++) {
      const segment = segments[i];
      const next = this.getProperty(current, segment);
      if (next === undefined) {
        // Create intermediate object
        if (current instanceof TonObject) {
          const newObj = new TonObject();
          current.set(segment, newObj);
          current = newObj;
        } else {
          this.setOwnProperty(current, segment, {});
          current = current[segment];
        }
      } else {
        current = next;
      }
    }

    const lastSegment = segments[segments.length - 1];
    if (current instanceof TonObject) {
      current.set(lastSegment, value);
    } else {
      this.setOwnProperty(current, lastSegment, value);
    }
  }

  /**
   * Gets a property from an object or TonObject
   */
  private getProperty(obj: any, property: string): any {
    if (obj instanceof TonValue) obj = obj.value;
    if (obj instanceof TonArray) obj = obj.items;
    const value = obj instanceof TonObject ? obj.getProperty(property)
      : obj != null && Object.prototype.hasOwnProperty.call(obj, property) ? obj[property] : undefined;
    return value instanceof TonValue ? value.value : value;
  }

  private setOwnProperty(obj: any, property: string, value: any): void {
    Object.defineProperty(obj, property, {
      value, configurable: true, writable: true, enumerable: true
    });
  }

  /**
   * Determines the type of a value
   */
  private getValueType(value: any): string {
    if (value === null) return 'null';
    if (value === undefined) return 'undefined';
    if (value instanceof TonObject) return 'object';
    if (value instanceof TonArray) return 'array';
    if (value instanceof TonValue) return this.getValueType(value.value);
    if (Array.isArray(value)) return 'array';
    if (value instanceof Date) return 'date';
    return typeof value;
  }

  /**
   * Adds a validation error
   */
  private addError(path: string, message: string, value?: any, rule?: string): void {
    this.errors.push({ path, message, value, rule });
  }
}

/**
 * Common schema rules for reuse
 */
export class SchemaRules {
  static string(options: Partial<SchemaRule> = {}): SchemaRule {
    return { type: 'string', ...options };
  }

  static number(options: Partial<SchemaRule> = {}): SchemaRule {
    return { type: 'number', ...options };
  }

  static boolean(options: Partial<SchemaRule> = {}): SchemaRule {
    return { type: 'boolean', ...options };
  }

  static array(itemRule?: SchemaRule, options: Partial<SchemaRule> = {}): SchemaRule {
    return { type: 'array', items: itemRule, ...options };
  }

  static object(properties: { [key: string]: SchemaRule }, options: Partial<SchemaRule> = {}): SchemaRule {
    return { type: 'object', properties, ...options };
  }

  static required(rule: SchemaRule): SchemaRule {
    return { ...rule, required: true };
  }

  static optional(rule: SchemaRule): SchemaRule {
    return { ...rule, required: false };
  }

  static email(): SchemaRule {
    return {
      type: 'string',
      pattern: /^[^\s@]+@[^\s@]+\.[^\s@]+$/
    };
  }

  static url(): SchemaRule {
    return {
      type: 'string',
      pattern: /^https?:\/\/.+/
    };
  }

  static uuid(): SchemaRule {
    return {
      type: 'string',
      pattern: uuidPattern
    };
  }

  static date(): SchemaRule {
    return {
      type: 'string',
      custom: (value: any, path: string) => {
        const date = new Date(value);
        if (isNaN(date.getTime())) {
          return {
            path,
            message: 'Invalid date format',
            value,
            rule: 'date'
          };
        }
        return null;
      }
    };
  }
}
