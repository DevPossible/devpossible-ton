// The browser counterpart of suite.cjs: proves the web bundle activates and works.
const vscode = require('vscode');

exports.run = async function run() {
  const [folder] = vscode.workspace.workspaceFolders;
  const uri = vscode.Uri.joinPath(folder.uri, 'person.ton');
  await vscode.window.showTextDocument(await vscode.workspace.openTextDocument(uri));
  let found = [];
  for (let attempt = 0; attempt < 100 && !found.length; attempt++) {
    await new Promise(done => setTimeout(done, 100));
    found = vscode.languages.getDiagnostics(uri);
  }
  // One finding, from the schema file read through the browser's virtual file system.
  if (found.length !== 1 || !/Expected string/.test(found[0].message)) {
    throw new Error(`Unexpected diagnostics: ${JSON.stringify(found.map(item => item.message))}`);
  }
  const symbols = await vscode.commands.executeCommand('vscode.executeDocumentSymbolProvider', uri);
  if (symbols[0]?.name !== '(person)') throw new Error('No outline');
  console.log('TON web checks passed.');
};
