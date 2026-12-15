// Runs tests/e2e/suite.cjs inside a real VS Code with only this extension loaded.
import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { runTests } from '@vscode/test-electron';

const root = resolve(fileURLToPath(import.meta.url), '../../..');
// Set when the script itself runs inside VS Code; it would start VS Code as plain Node.
delete process.env.ELECTRON_RUN_AS_NODE;
const profile = mkdtempSync(join(tmpdir(), 'ton-e2e-'));

await runTests({
  extensionDevelopmentPath: root,
  extensionTestsPath: join(root, 'tests/e2e/suite.cjs'),
  launchArgs: [
    join(root, 'tests/e2e/workspace'), '--disable-extensions',
    '--user-data-dir', join(profile, 'data'), '--extensions-dir', join(profile, 'extensions')
  ]
});
