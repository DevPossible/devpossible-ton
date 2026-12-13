import typescript from 'rollup-plugin-typescript2';
import { dts } from 'rollup-plugin-dts';
import { readFileSync } from 'fs';
import { fileURLToPath } from 'url';
import { dirname, resolve } from 'path';

const __filename = fileURLToPath(import.meta.url);
const __dirname = dirname(__filename);

const pkg = JSON.parse(readFileSync(resolve(__dirname, './package.json'), 'utf-8'));

export default [{
  input: 'src/index.ts',
  output: [
    {
      file: pkg.main,
      format: 'cjs',
      sourcemap: true,
      exports: 'named'
    },
    {
      file: pkg.module,
      format: 'esm',
      sourcemap: true
    }
  ],
  external: [
    ...Object.keys(pkg.dependencies || {}),
    ...Object.keys(pkg.peerDependencies || {})
  ],
  plugins: [
    typescript({
      tsconfig: './tsconfig.json',
      // The plugin default uses a nullable extglob that patched picomatch rejects.
      include: ['**/*.ts'],
      clean: true,
      tsconfigOverride: { compilerOptions: { declaration: false, declarationMap: false } }
    })
  ]
}, {
  input: 'src/index.ts',
  output: [{ file: pkg.types, format: 'es' }, { file: 'dist/index.d.cts', format: 'es' }],
  plugins: [dts()]
}];
