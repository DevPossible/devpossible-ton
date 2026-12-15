/**
 * TON (Text Object Notation) for VS Code. This file only adapts the features in ./core
 * to the editor API. It uses no Node APIs, so the same code runs in VS Code for the Web.
 */

import * as vscode from 'vscode';
import { formatPreserving, TonRange } from '@devpossible/ton';
import { buildModel, Model, SchemaSource, schemaReference } from './core/model';
import { diagnose } from './core/diagnostics';
import { complete, Suggestion } from './core/completion';
import {
  definition, foldingRanges, hover, outline, OutlineItem, prepareRename, references, rename
} from './core/navigation';
import { semanticSpans, tokenModifiers, tokenTypes } from './core/semantic';
import { jsonToTon, tonToJson } from './core/convert';

const language = 'ton';
const maxSchemaBytes = 2 * 1024 * 1024;
const legend = new vscode.SemanticTokensLegend([...tokenTypes], [...tokenModifiers]);

interface Loaded {
  model: Model;
  schemaError?: string;
}

/** One model per document version, rebuilt when a schema file changes. */
const cache = new Map<string, { version: number; loaded: Promise<Loaded> }>();

function load(document: vscode.TextDocument): Promise<Loaded> {
  const key = document.uri.toString();
  const cached = cache.get(key);
  if (cached?.version === document.version) return cached.loaded;
  const loaded = read(document);
  cache.set(key, { version: document.version, loaded });
  return loaded;
}

async function read(document: vscode.TextDocument): Promise<Loaded> {
  const text = document.getText();
  const alone = buildModel(text);
  const uri = schemaUri(document, schemaReference(alone.tree)?.path);
  if (!uri || uri.toString() === document.uri.toString()) return { model: alone };
  try {
    return { model: buildModel(text, await readSchema(uri)) };
  } catch (error) {
    const reason = error instanceof Error ? error.message : String(error);
    return { model: alone, schemaError: `Cannot read schema file ${uri.fsPath}: ${reason}` };
  }
}

/** The header's schema file, or else the first ton.schemas entry whose pattern matches. */
function schemaUri(document: vscode.TextDocument, reference: string | undefined): vscode.Uri | undefined {
  const folder = vscode.workspace.getWorkspaceFolder(document.uri);
  if (reference) return resolve(reference, vscode.Uri.joinPath(document.uri, '..'));
  const schemas = vscode.workspace.getConfiguration(language, document.uri).get<Record<string, string | string[]>>('schemas');
  for (const [schema, patterns] of Object.entries(schemas ?? {})) {
    const matches = [patterns].flat().some(pattern => vscode.languages.match(
      { pattern: folder ? new vscode.RelativePattern(folder, pattern) : pattern }, document
    ) > 0);
    if (matches) return resolve(schema, folder?.uri ?? vscode.Uri.joinPath(document.uri, '..'));
  }
  return undefined;
}

function resolve(path: string, base: vscode.Uri): vscode.Uri {
  if (/^([A-Za-z]:[\\/]|\/)/.test(path)) return base.with({ path: vscode.Uri.file(path).path });
  return vscode.Uri.joinPath(base, path.replace(/\\/g, '/'));
}

async function readSchema(uri: vscode.Uri): Promise<SchemaSource> {
  // An open editor holds newer text than the file on disk.
  const open = vscode.workspace.textDocuments.find(document => document.uri.toString() === uri.toString());
  if (open) return { uri: uri.toString(), text: open.getText() };
  if ((await vscode.workspace.fs.stat(uri)).size > maxSchemaBytes) throw new Error('the file is larger than 2 MB');
  const bytes = await vscode.workspace.fs.readFile(uri);
  return { uri: uri.toString(), text: new TextDecoder().decode(bytes) };
}

function toRange(document: vscode.TextDocument, range: TonRange): vscode.Range {
  return new vscode.Range(document.positionAt(range.start), document.positionAt(range.end));
}

async function locations(document: vscode.TextDocument, items: (TonRange & { uri?: string })[]) {
  return Promise.all(items.map(async item => {
    if (!item.uri) return new vscode.Location(document.uri, toRange(document, item));
    const other = await vscode.workspace.openTextDocument(vscode.Uri.parse(item.uri));
    return new vscode.Location(other.uri, toRange(other, item));
  }));
}

const completionKinds: Record<Suggestion['kind'], vscode.CompletionItemKind> = {
  property: vscode.CompletionItemKind.Property, class: vscode.CompletionItemKind.Class,
  enumValue: vscode.CompletionItemKind.EnumMember, enum: vscode.CompletionItemKind.Enum,
  type: vscode.CompletionItemKind.TypeParameter, constraint: vscode.CompletionItemKind.Function,
  value: vscode.CompletionItemKind.Value, header: vscode.CompletionItemKind.Keyword
};

const symbolKinds: Record<OutlineItem['kind'], vscode.SymbolKind> = {
  object: vscode.SymbolKind.Object, array: vscode.SymbolKind.Array, property: vscode.SymbolKind.Property,
  schema: vscode.SymbolKind.Interface, enum: vscode.SymbolKind.Enum, enumValue: vscode.SymbolKind.EnumMember
};

function registerDiagnostics(context: vscode.ExtensionContext): void {
  const collection = vscode.languages.createDiagnosticCollection(language);
  const timers = new Map<string, ReturnType<typeof setTimeout>>();

  const validate = async (document: vscode.TextDocument) => {
    if (document.languageId !== language) return;
    if (!vscode.workspace.getConfiguration(language, document.uri).get('validate.enable', true)) {
      collection.delete(document.uri);
      return;
    }
    const version = document.version;
    const { model, schemaError } = await load(document);
    if (document.isClosed || document.version !== version) return;
    collection.set(document.uri, diagnose(model, { schemaError }).map(problem => {
      const diagnostic = new vscode.Diagnostic(toRange(document, problem), problem.message,
        problem.severity === 'error' ? vscode.DiagnosticSeverity.Error : vscode.DiagnosticSeverity.Warning);
      diagnostic.source = 'TON';
      diagnostic.code = problem.code;
      return diagnostic;
    }));
  };
  const schedule = (document: vscode.TextDocument) => {
    const key = document.uri.toString();
    clearTimeout(timers.get(key));
    timers.set(key, setTimeout(() => void validate(document), 200));
  };
  const refresh = () => {
    cache.clear();
    vscode.workspace.textDocuments.forEach(schedule);
  };

  const watcher = vscode.workspace.createFileSystemWatcher('**/*.ton');
  context.subscriptions.push(
    collection, watcher,
    watcher.onDidChange(refresh), watcher.onDidCreate(refresh), watcher.onDidDelete(refresh),
    vscode.workspace.onDidOpenTextDocument(schedule),
    vscode.workspace.onDidChangeTextDocument(event => {
      if (event.document.languageId !== language) return;
      // Other open documents may use this one as their schema.
      for (const key of cache.keys()) {
        if (key !== event.document.uri.toString()) cache.delete(key);
      }
      vscode.workspace.textDocuments.forEach(schedule);
    }),
    vscode.workspace.onDidCloseTextDocument(document => {
      cache.delete(document.uri.toString());
      collection.delete(document.uri);
    }),
    vscode.workspace.onDidChangeConfiguration(event => {
      if (event.affectsConfiguration(language)) refresh();
    }),
    { dispose: () => timers.forEach(clearTimeout) }
  );
  vscode.workspace.textDocuments.forEach(schedule);
}

function registerLanguageFeatures(context: vscode.ExtensionContext): void {
  const selector: vscode.DocumentSelector = { language };
  const offsetOf = (document: vscode.TextDocument, position: vscode.Position) => document.offsetAt(position);

  context.subscriptions.push(
    vscode.languages.registerCompletionItemProvider(selector, {
      async provideCompletionItems(document, position) {
        const { model } = await load(document);
        return complete(model, offsetOf(document, position)).map((suggestion, index) => {
          const item = new vscode.CompletionItem(suggestion.label, completionKinds[suggestion.kind]);
          item.insertText = new vscode.SnippetString(suggestion.insert);
          item.detail = suggestion.detail;
          item.range = new vscode.Range(position.translate(0, -suggestion.replace), position);
          item.sortText = String(index).padStart(4, '0');
          return item;
        });
      }
    }, '(', '|', '=', ':', '/'),

    vscode.languages.registerHoverProvider(selector, {
      async provideHover(document, position) {
        const found = hover((await load(document)).model, offsetOf(document, position));
        return found && new vscode.Hover(new vscode.MarkdownString(found.markdown), toRange(document, found.range));
      }
    }),

    vscode.languages.registerDocumentSymbolProvider(selector, {
      async provideDocumentSymbols(document) {
        const convert = (item: OutlineItem): vscode.DocumentSymbol => {
          const symbol = new vscode.DocumentSymbol(item.name, item.detail, symbolKinds[item.kind],
            toRange(document, item), toRange(document, item.selection));
          symbol.children = item.children.map(convert);
          return symbol;
        };
        return outline((await load(document)).model).map(convert);
      }
    }),

    vscode.languages.registerFoldingRangeProvider(selector, {
      async provideFoldingRanges(document) {
        return foldingRanges((await load(document)).model).flatMap(range => {
          const { start, end } = toRange(document, range);
          // Leave the closing line visible.
          const last = range.comment ? end.line : end.line - 1;
          return last > start.line
            ? [new vscode.FoldingRange(start.line, last, range.comment ? vscode.FoldingRangeKind.Comment : undefined)] : [];
        });
      }
    }),

    vscode.languages.registerDefinitionProvider(selector, {
      async provideDefinition(document, position) {
        const { model } = await load(document);
        const offset = offsetOf(document, position);
        const reference = schemaReference(model.tree);
        if (reference && model.external && reference.range.start <= offset && offset <= reference.range.end) {
          return new vscode.Location(vscode.Uri.parse(model.external.uri), new vscode.Position(0, 0));
        }
        return locations(document, definition(model, offset));
      }
    }),

    vscode.languages.registerReferenceProvider(selector, {
      async provideReferences(document, position, options) {
        const found = references((await load(document)).model, offsetOf(document, position));
        return locations(document, found.filter(item => options.includeDeclaration || !item.declaration));
      }
    }),

    vscode.languages.registerDocumentHighlightProvider(selector, {
      async provideDocumentHighlights(document, position) {
        return references((await load(document)).model, offsetOf(document, position))
          .filter(item => !item.uri)
          .map(item => new vscode.DocumentHighlight(toRange(document, item)));
      }
    }),

    vscode.languages.registerRenameProvider(selector, {
      async prepareRename(document, position) {
        const target = prepareRename((await load(document)).model, offsetOf(document, position));
        const range = toRange(document, target);
        // Offer the name without the quotes a quoted property name carries.
        const text = document.getText(range);
        return /^["'`]/.test(text) ? { range, placeholder: target.name } : range;
      },
      async provideRenameEdits(document, position, newName) {
        const edit = new vscode.WorkspaceEdit();
        for (const change of rename((await load(document)).model, offsetOf(document, position), newName)) {
          edit.replace(document.uri, toRange(document, change), change.newText);
        }
        return edit;
      }
    }),

    vscode.languages.registerDocumentSemanticTokensProvider(selector, {
      async provideDocumentSemanticTokens(document) {
        const builder = new vscode.SemanticTokensBuilder(legend);
        for (const span of semanticSpans((await load(document)).model)) {
          const range = toRange(document, span);
          if (range.isSingleLine) builder.push(range, span.type, span.declaration ? ['declaration'] : []);
        }
        return builder.build();
      }
    }, legend),

    vscode.languages.registerDocumentFormattingEditProvider(selector, {
      provideDocumentFormattingEdits(document, options) {
        const text = document.getText();
        const formatted = formatPreserving(text, {
          indentSize: options.tabSize,
          insertSpaces: options.insertSpaces,
          maxLineLength: vscode.workspace.getConfiguration(language, document.uri).get('format.maxLineLength', 100)
        });
        return formatted === text ? []
          : [vscode.TextEdit.replace(toRange(document, { start: 0, end: text.length }), formatted)];
      }
    })
  );
}

function registerCommands(context: vscode.ExtensionContext): void {
  const convert = (from: string, to: string, transform: (text: string) => string) => async () => {
    const editor = vscode.window.activeTextEditor;
    if (!editor) return;
    const { document, selection } = editor;
    const text = selection.isEmpty ? document.getText() : document.getText(selection);
    try {
      const content = transform(text);
      const result = await vscode.workspace.openTextDocument({ language: to, content });
      await vscode.window.showTextDocument(result, vscode.ViewColumn.Beside);
    } catch (error) {
      const reason = error instanceof Error ? error.message : String(error);
      await vscode.window.showErrorMessage(`This is not valid ${from}: ${reason}`);
    }
  };
  context.subscriptions.push(
    vscode.commands.registerCommand('ton.convertToJson', convert('TON', 'json', text => tonToJson(text))),
    vscode.commands.registerCommand('ton.convertFromJson', convert('JSON', language, jsonToTon))
  );
}

export function activate(context: vscode.ExtensionContext): void {
  registerDiagnostics(context);
  registerLanguageFeatures(context);
  registerCommands(context);
}

export function deactivate(): void {
  cache.clear();
}
