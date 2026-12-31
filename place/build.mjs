// Makes the program for another place: one file that needs nothing but Node. Usage: npm run build:place
import { build } from 'esbuild';
import { fileURLToPath } from 'node:url';

const root = fileURLToPath(new URL('..', import.meta.url));
await build({
  absWorkingDir: root, entryPoints: ['place/index.ts'], outfile: 'dist/kui-watcher-place.mjs', bundle: true, platform: 'node', target: 'node22', format: 'esm', conditions: ['react-server'], logLevel: 'info',
  // Some packages in it still ask for their parts the old way.
  banner: { js: "import { createRequire as makeRequire } from 'node:module'; const require = makeRequire(import.meta.url);" },
});
