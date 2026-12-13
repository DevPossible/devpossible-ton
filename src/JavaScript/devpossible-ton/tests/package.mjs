// @TestID: INT-PACKAGE-101 (F-012-05)
// Exercise the tarball outside the source tree so the build cannot hide missing files.
import assert from 'assert';
import { execFileSync } from 'child_process';
import { mkdtempSync, rmSync, writeFileSync } from 'fs';
import { tmpdir } from 'os';
import { join, resolve } from 'path';

const cwd = mkdtempSync(join(tmpdir(), 'ton-consumer-'));
const npm = process.env.npm_execpath;
// A nested npm install cannot accept an inherited global script allowlist.
const env = { ...process.env };
delete env.npm_config_allow_scripts;
const run = (args, directory = cwd) => execFileSync(process.execPath, args, {
  cwd: directory,
  env,
  encoding: 'utf8',
  stdio: ['ignore', 'pipe', 'inherit']
});
try {
  const packed = run([npm, 'pack', '--json', '--ignore-scripts', '--pack-destination', cwd], process.cwd());
  const [{ filename }] = JSON.parse(packed);
  writeFileSync(join(cwd, 'package.json'), '{"private":true}');
  run([npm, 'install', '--ignore-scripts', '--offline', '--no-audit', '--no-fund', './' + filename]);
  const probe = [
    "const doc = new ton.TonParser().parse('{id = [1, 2]}');",
    "if (doc.rootObject.get('id').type !== 'array') throw Error('Array type lost');",
    "console.log(ton.parse(doc.toString()).id.join(','));"
  ].join('\n');
  assert.strictEqual(run(['--input-type=module', '-e', 'import * as ton from "@devpossible/ton";\n' + probe]).trim(), '1,2');
  assert.strictEqual(run(['--input-type=commonjs', '-e', 'const ton = require("@devpossible/ton");\n' + probe]).trim(), '1,2');
  for (const extension of ['mts', 'cts']) {
    writeFileSync(join(cwd, 'consumer.' + extension), [
      "import { TonParser, TonDocument } from '@devpossible/ton';",
      "const doc: TonDocument = new TonParser().parse('{}');"
    ].join('\n'));
  }
  console.log(run([resolve('node_modules/typescript/bin/tsc'), '--strict', '--noEmit',
    '--module', 'nodenext', 'consumer.mts', 'consumer.cts']));
  console.log('Package consumers passed (ESM, CommonJS and NodeNext TypeScript).');
} finally {
  rmSync(cwd, { recursive: true, force: true });
}
