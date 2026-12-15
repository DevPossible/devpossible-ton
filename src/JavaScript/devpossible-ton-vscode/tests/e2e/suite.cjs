const assert = require('node:assert');
const vscode = require('vscode');

async function until(read, what) {
  for (let attempt = 0; attempt < 100; attempt++) {
    const value = await read();
    if (value) return value;
    await new Promise(done => setTimeout(done, 100));
  }
  throw new Error(`Timed out waiting for ${what}`);
}

exports.run = async function run() {
  const [folder] = vscode.workspace.workspaceFolders;
  const uri = vscode.Uri.joinPath(folder.uri, 'person.ton');
  const document = await vscode.workspace.openTextDocument(uri);
  const editor = await vscode.window.showTextDocument(document);
  assert.strictEqual(document.languageId, 'ton');
  const command = (name, ...args) => vscode.commands.executeCommand(name, uri, ...args);
  const position = fragment => document.positionAt(document.getText().indexOf(fragment) + 1);

  const diagnostics = await until(() => {
    const found = vscode.languages.getDiagnostics(uri);
    return found.length && found;
  }, 'diagnostics');
  assert.deepStrictEqual(diagnostics.map(item => document.getText(item.range)), ['5']);
  assert.match(diagnostics[0].message, /Expected string/);

  const symbols = await command('vscode.executeDocumentSymbolProvider');
  assert.strictEqual(symbols[0].name, '(person)');

  const hovers = await command('vscode.executeHoverProvider', position('name='));
  assert.match(hovers.flatMap(hover => hover.contents.map(content => content.value)).join(), /string\(required\)/);

  const definitions = await command('vscode.executeDefinitionProvider', position('name='));
  assert.ok((definitions[0].uri ?? definitions[0].targetUri).path.endsWith('/schema.ton'));

  const completions = await command('vscode.executeCompletionItemProvider', position('|dev|'));
  assert.ok(completions.items.some(item => item.label === 'lead'));

  const legend = await command('vscode.provideDocumentSemanticTokensLegend');
  const tokens = await command('vscode.provideDocumentSemanticTokens');
  assert.ok(legend.tokenTypes.includes('enumMember') && tokens.data.length > 0);

  const edits = await command('vscode.executeFormatDocumentProvider', { tabSize: 4, insertSpaces: true });
  const change = new vscode.WorkspaceEdit();
  change.set(uri, edits);
  await vscode.workspace.applyEdit(change);
  assert.match(document.getText(), /^ {4}name = 5, \/\/ wrong type\r?$/m);

  await vscode.commands.executeCommand('ton.convertToJson');
  const json = await until(() => vscode.window.activeTextEditor !== editor &&
    vscode.window.activeTextEditor?.document.languageId === 'json' && vscode.window.activeTextEditor.document, 'JSON');
  assert.strictEqual(JSON.parse(json.getText()).name, 5);

  await vscode.commands.executeCommand('workbench.action.files.revert');
  await vscode.window.showTextDocument(document);
  await vscode.commands.executeCommand('workbench.action.files.revert');
  console.log('TON end-to-end checks passed.');
};
