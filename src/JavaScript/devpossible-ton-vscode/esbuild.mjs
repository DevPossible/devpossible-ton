// Bundles the extension twice: for the desktop extension host and for VS Code for the Web.
// The TON library is bundled from its source, so the two never drift apart.
import * as esbuild from 'esbuild';

const production = process.argv.includes('--production');
const watch = process.argv.includes('--watch');

const shared = {
  entryPoints: ['src/extension.ts'],
  bundle: true,
  format: 'cjs',
  external: ['vscode'],
  alias: { '@devpossible/ton': '../devpossible-ton/src/index.ts' },
  minify: production,
  sourcemap: !production,
  logLevel: 'info'
};

const builds = [
  { ...shared, platform: 'node', target: 'node18', outfile: 'dist/node/extension.js' },
  // A Node import anywhere in the graph fails this build.
  { ...shared, platform: 'browser', target: 'es2022', outfile: 'dist/web/extension.js' }
];

if (watch) {
  for (const options of builds) await (await esbuild.context(options)).watch();
} else {
  await Promise.all(builds.map(options => esbuild.build(options)));
}
