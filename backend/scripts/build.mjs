import { build } from 'esbuild';

await build({
  entryPoints: ['src/lambda.ts'], outfile: 'dist/lambda.mjs', bundle: true, platform: 'node', target: 'node24', format: 'esm',
  minify: true, sourcemap: true, sourcesContent: false,
  // ESM に束ねた CommonJS のパッケージが require を使えるようにする
  banner: { js: "import { createRequire } from 'node:module'; const require = createRequire(import.meta.url);" },
});
