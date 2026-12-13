/**
 * Integration Tests
 * Copyright (c) 2024 DevPossible, LLC
 */

import { TonParser } from '../../src/parser/TonParser';
import { TonSerializer, TonSerializeOptions } from '../../src/serializer/TonSerializer';
import { TonValidator } from '../../src/validator/TonValidator';
import { TonDocument } from '../../src/models';
import * as fs from 'fs';
import * as path from 'path';
import { tmpdir } from 'os';

describe('Integration Tests', () => {
  describe('End-to-End Workflow', () => {
    test('should parse, validate, and serialize a document', () => {
      const input = `{
        name: "MyApp",
        version: "1.0.0",
        config: {
          port: 8080,
          debug: true
        }
      }`;

      // Parse
      const parser = new TonParser();
      const doc = parser.parse(input);

      // Validate
      const schema = {
        '/name': { type: 'string', required: true },
        '/version': { type: 'string', required: true },
        '/config/port': { type: 'number' },
        '/config/debug': { type: 'boolean' }
      };

      const validator = new TonValidator(schema);
      const validationResult = validator.validate(doc);
      expect(validationResult.valid).toBe(true);

      // Serialize
      const serializer = new TonSerializer();
      const output = serializer.serialize(doc, TonSerializeOptions.Compact);

      expect(output).toContain("name = 'MyApp'");
      expect(output).toContain("version = '1.0.0'");
      expect(output).toContain('port = 8080');
      expect(output).toContain('debug = true');
    });

    test('should handle complex document with all features', () => {
      const input = `{
        // Application configuration
        name:string: "Enterprise App",
        version: $"2.0.0",
        port: %8080,
        secure: &true,
        releaseDate: ^"2024-01-01",
        environment: |production|,
        features: |auth|api|logging|,
        instanceId: 550e8400-e29b-41d4-a716-446655440000,

        database: Database(1) {
          host: "localhost",
          port: 5432,
          credentials: {
            username: "admin",
            password: """
              SuperSecret
              Password123
            """
          }
        },

        servers: [
          { name: "web1", ip: "10.0.0.1" },
          { name: "web2", ip: "10.0.0.2" }
        ],

        /* Multi-line
           comment block */
        metadata: {
          tags: ["production", "critical"],
          monitoring: true
        }
      }`;

      const parser = new TonParser();
      const doc = parser.parse(input);

      const root = doc.toJSON();
      expect(root.name).toBe('Enterprise App');
      expect(root.version).toBe('2.0.0');
      expect(root.port).toBe(8080);
      expect(root.secure).toBe(true);
      expect(root.releaseDate).toEqual(new Date('2024-01-01'));
      expect(root.environment).toBe('production');
      expect(root.features).toEqual(['auth', 'api', 'logging']);
      expect(root.instanceId).toBe('550e8400-e29b-41d4-a716-446655440000');
      expect(root.database._className).toBe('Database');
      expect(root.database._instanceId).toBe(1);
      expect(root.database.credentials.password).toContain('SuperSecret');
      expect(root.servers).toHaveLength(2);
      expect(root.metadata.tags).toEqual(['production', 'critical']);
    });
  });

  describe('File Operations', () => {
    let testDir: string;
    let testFile: string;

    beforeAll(() => {
      testDir = fs.mkdtempSync(path.join(tmpdir(), 'ton-files-'));
      testFile = path.join(testDir, 'test.ton');
    });

    afterAll(() => {
      if (fs.existsSync(testFile)) {
        fs.unlinkSync(testFile);
      }
      if (fs.existsSync(testDir)) {
        fs.rmdirSync(testDir);
      }
    });

    // @TestID: INT-BASIC-003, INT-BASIC-004
    test('should read and write TON files', () => {
      const data = {
        name: 'Test',
        value: 42
      };

      // Create document
      const doc = TonDocument.fromObject(data);

      // Serialize and write
      const serializer = new TonSerializer();
      const content = serializer.serialize(doc, TonSerializeOptions.Pretty);
      fs.writeFileSync(testFile, content, 'utf8');

      // Read and parse
      const readContent = fs.readFileSync(testFile, 'utf8');
      const parser = new TonParser();
      const parsedDoc = parser.parse(readContent);

      expect(parsedDoc.toJSON()).toEqual(data);
    });

    test('should handle streaming operations', async () => {
      const data = {
        items: Array.from({ length: 100 }, (_, i) => ({
          id: i,
          value: `item-${i}`
        }))
      };

      const doc = TonDocument.fromObject(data);
      const serializer = new TonSerializer();
      const content = serializer.serialize(doc, TonSerializeOptions.Compact);

      // Simulate streaming
      const chunks = [];
      const chunkSize = 100;
      for (let i = 0; i < content.length; i += chunkSize) {
        chunks.push(content.slice(i, i + chunkSize));
      }

      // Reassemble and parse
      const reassembled = chunks.join('');
      const parser = new TonParser();
      const result = parser.parse(reassembled);

      expect(result.toJSON().items).toHaveLength(100);
      expect(result.toJSON().items[0]).toEqual({ id: 0, value: 'item-0' });
      expect(result.toJSON().items[99]).toEqual({ id: 99, value: 'item-99' });
    });
  });

  describe('Error Recovery', () => {
    // @TestID: INT-ERROR-001, EDG-ERROR-008
    test('should provide helpful error messages', () => {
      const parser = new TonParser({ strictDuplicateKeys: true });
      expect(() => parser.parse('{ unclosed')).toThrow(/Expected Equals/);
      expect(() => parser.parse('{ "key": }')).toThrow(/Unexpected token/);
      expect(() => parser.parse('{ duplicate: 1, duplicate: 2 }')).toThrow(/Duplicate property/);
    });

    // @TestID: EDG-ERROR-001
    test('should handle partial documents gracefully', () => {
      const parser = new TonParser();
      expect(() => parser.parse('{ name: "Test", // Incomplete')).toThrow(/Expected }/);
      expect(parser.parse('{ name: "Test" }').toJSON().name).toBe('Test');
    });
  });

  describe('Performance', () => {
    test('should handle large documents efficiently', () => {
      const largeData = {
        items: Array.from({ length: 10000 }, (_, i) => ({
          id: i,
          name: `Item ${i}`,
          value: (i * 271) % 1000,
          active: i % 2 === 0,
          tags: ['tag1', 'tag2', 'tag3']
        }))
      };

      const startTime = Date.now();

      // Create and serialize
      const doc = TonDocument.fromObject(largeData);
      const serializer = new TonSerializer();
      const serialized = serializer.serialize(doc, TonSerializeOptions.Compact);

      // Parse back
      const parser = new TonParser();
      const parsed = parser.parse(serialized);

      const endTime = Date.now();
      const duration = endTime - startTime;

      // Should complete within reasonable time (5 seconds)
      expect(duration).toBeLessThan(5000);
      expect(parsed.toJSON().items).toHaveLength(10000);
    });

    test('should handle deeply nested structures', () => {
      // Create deeply nested object
      let current: any = { value: 'deepest' };
      for (let i = 0; i < 100; i++) {
        current = { level: current };
      }

      const doc = TonDocument.fromObject(current);
      const serializer = new TonSerializer();
      const serialized = serializer.serialize(doc, TonSerializeOptions.Compact);

      const parser = new TonParser();
      const parsed = parser.parse(serialized);

      // Navigate to deepest level
      let result = parsed.toJSON();
      for (let i = 0; i < 100; i++) {
        result = result.level;
      }

      expect(result.value).toBe('deepest');
    });
  });

  describe('Type Conversion', () => {
    test('should convert between TON and JSON', () => {
      const tonInput = `{
        name: "Test",
        value: 42,
        active: true,
        items: [1, 2, 3]
      }`;

      const parser = new TonParser();
      const doc = parser.parse(tonInput);

      // Convert to JSON
      const json = JSON.stringify(doc.toJSON());
      const jsonObj = JSON.parse(json);

      expect(jsonObj.name).toBe('Test');
      expect(jsonObj.value).toBe(42);
      expect(jsonObj.active).toBe(true);
      expect(jsonObj.items).toEqual([1, 2, 3]);

      // Convert back to TON
      const newDoc = TonDocument.fromObject(jsonObj);
      const serializer = new TonSerializer();
      const tonOutput = serializer.serialize(newDoc, TonSerializeOptions.Compact);

      expect(tonOutput).toContain("name = 'Test'");
      expect(tonOutput).toContain('value = 42');
    });

    test('should preserve type information', () => {
      const input = `{
        date: ^"2024-01-01",
        status: |active|,
        permissions: |read|write|,
        guid: 550e8400-e29b-41d4-a716-446655440000,
        config: Config {
          setting: "value"
        }
      }`;

      const parser = new TonParser();
      const doc = parser.parse(input);
      const root = doc.toJSON();

      expect(root.date).toBeInstanceOf(Date);
      expect(root.status).toBe('active');
      expect(root.permissions).toEqual(['read', 'write']);
      expect(root.guid).toBe('550e8400-e29b-41d4-a716-446655440000');
      expect(root.config._className).toBe('Config');
    });
  });
});
