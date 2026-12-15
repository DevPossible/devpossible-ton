// Runs web-suite.js inside VS Code for the Web, in a headless browser.
import { resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import * as esbuild from 'esbuild';
import { runTests } from '@vscode/test-web';

const root = resolve(fileURLToPath(import.meta.url), '../../..');
const suite = resolve(root, 'dist/web-test/suite.js');
await esbuild.build({
  entryPoints: [resolve(root, 'tests/e2e/web-suite.js')], outfile: suite,
  bundle: true, format: 'cjs', platform: 'browser', external: ['vscode']
});
await runTests({
  browserType: 'chromium',
  headless: true,
  extensionDevelopmentPath: root,
  extensionTestsPath: suite,
  folderPath: resolve(root, 'tests/e2e/workspace')
});
