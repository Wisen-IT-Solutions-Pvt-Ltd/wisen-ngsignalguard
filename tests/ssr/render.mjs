// Prints the server-rendered HTML of ./app.ts. Runs in its own process, because
// the server and browser DOM adapters cannot share one.
import { build } from 'esbuild';
import { mkdirSync } from 'node:fs';
import { resolve } from 'node:path';
import { pathToFileURL } from 'node:url';

const outfile = resolve('node_modules/.cache/signalguard-ssr/server.mjs');
mkdirSync(resolve(outfile, '..'), { recursive: true });
await build({
  stdin: {
    contents: `import '@angular/compiler';
import { bootstrapApplication } from '@angular/platform-browser';
import { provideServerRendering, renderApplication } from '@angular/platform-server';
import { App, appConfig } from './tests/ssr/app';
const config = appConfig({ name: 'erin', delay: 0 });
export const html = () => renderApplication((c) => bootstrapApplication(App, { providers: [...config.providers, provideServerRendering()] }, c), { document: '<html><head></head><body><app-root></app-root></body></html>', url: '/' });`,
    resolveDir: process.cwd(),
    loader: 'ts',
  },
  bundle: true,
  packages: 'external',
  format: 'esm',
  platform: 'node',
  target: 'es2022',
  outfile,
  tsconfigRaw: { compilerOptions: { experimentalDecorators: true } },
  ...(process.argv[2] ? { alias: { 'wisen-ngsignalguard': resolve(process.argv[2]) } } : {}),
});
// The Angular CLI defines this constant in server builds.
globalThis.ngServerMode = true;
const { html } = await import(pathToFileURL(outfile).href);
process.stdout.write(await html());
