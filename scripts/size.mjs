// Incremental bundle size, measured the way a consumer sees it: a minimal
// standalone Angular app is built with the Angular CLI (AOT, production
// optimization) with and without the library, and the gzipped JavaScript is
// compared. The built package (dist/) is linked in under its real name.
//
// `target` is the design goal from the specification; `budget` is the enforced
// regression limit, set from the measured size. Both are gzip bytes.
import { exec } from 'node:child_process';
import { existsSync, mkdirSync, readFileSync, readdirSync, rmSync, statSync, symlinkSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { promisify } from 'node:util';
import { gzipSync } from 'node:zlib';

const run = promisify(exec);
const PARALLEL = 2;
const dist = resolve('dist/wisen-ngsignalguard');
if (!existsSync(join(dist, 'package.json'))) {
  console.error('Run `npm run build` first.');
  process.exit(1);
}

// Inside the workspace, so @angular/* resolve from the workspace node_modules.
const app = resolve('.size-consumer');
rmSync(app, { recursive: true, force: true });
mkdirSync(join(app, 'node_modules'), { recursive: true });
symlinkSync(dist, join(app, 'node_modules', 'wisen-ngsignalguard'), 'junction');

const lib = 'wisen-ngsignalguard';
const variants = {
  baseline: { imports: '', state: `signal({ name: 'a', items: [1] })` },
  core: { imports: `import { guardedSignal } from '${lib}';`, state: `guardedSignal({ name: 'a', items: [1] }, { name: 'state' })` },
  immutable: { imports: `import { immutableSignal, patchSignal } from '${lib}';`, state: `immutableSignal({ name: 'a', items: [1] })`, body: `patchSignal(this.state, { name: 'b' });` },
  collections: { imports: `import { guardedSignal, collectionGuard } from '${lib}';`, state: `guardedSignal({ name: 'a', items: [1] }, { collections: collectionGuard })` },
  configured: { imports: `import { guardedSignal, provideSignalGuard } from '${lib}';`, state: `guardedSignal({ name: 'a', items: [1] })`, providers: `provideSignalGuard({ mode: 'throw' }),` },
  full: {
    imports: `import * as sg from '${lib}';`,
    state: `sg.guardedSignal({ name: 'a', items: [1] }, { collections: sg.collectionGuard })`,
    providers: `sg.provideSignalGuard(), sg.provideSignalGuardReporter({ report: (d) => console.log(sg.formatDiagnostic(d)) }),`,
    body: `const g = inject(sg.SignalGuardService);
    sg.patchSignal(this.state, { name: 'b' });
    console.log(sg.immutableSignal([1])(), sg.guardedReadonly(this.state)(), sg.snapshot(this.state()), sg.unguard(this.state()), sg.SignalMutationError, g.exportJSON(), g.statistics(), g.latestDiagnostic(), g.getRegisteredSignals());`,
  },
};

const projects = {};
for (const [name, v] of Object.entries(variants)) {
  mkdirSync(join(app, name), { recursive: true });
  writeFileSync(
    join(app, name, 'main.ts'),
    `import { Component, inject, provideZonelessChangeDetection, signal } from '@angular/core';
import { bootstrapApplication } from '@angular/platform-browser';
${v.imports}

@Component({ selector: 'app-root', template: '{{ state().name }} {{ other() }}' })
class App {
  readonly other = signal(inject(Object as any, { optional: true }) ? 1 : 2);
  readonly state = ${v.state};
  constructor() {
    this.state.update((s) => ({ ...s, name: 'c' }));
    ${v.body ?? ''}
  }
}

bootstrapApplication(App, { providers: [provideZonelessChangeDetection(), ${v.providers ?? ''}] }).catch((e) => console.error(e));
`,
  );
  writeFileSync(join(app, name, 'index.html'), '<!doctype html><html><head><title>c</title></head><body><app-root></app-root></body></html>');
  writeFileSync(
    join(app, `tsconfig.${name}.json`),
    JSON.stringify({ compilerOptions: { target: 'ES2022', module: 'ES2022', moduleResolution: 'bundler', strict: true, lib: ['ES2022', 'DOM'], skipLibCheck: true }, files: [`${name}/main.ts`] }),
  );
  projects[name] = {
    projectType: 'application',
    root: '',
    sourceRoot: name,
    architect: {
      build: {
        builder: '@angular/build:application',
        options: { outputPath: `dist/${name}`, index: `${name}/index.html`, browser: `${name}/main.ts`, tsConfig: `tsconfig.${name}.json`, optimization: true, outputHashing: 'none', extractLicenses: false, sourceMap: false },
      },
    },
  };
}
writeFileSync(join(app, 'angular.json'), JSON.stringify({ version: 1, cli: { analytics: false, cache: { enabled: false } }, projects }));
writeFileSync(join(app, 'package.json'), JSON.stringify({ name: 'size-consumer', private: true }));

const ng = resolve('node_modules/@angular/cli/bin/ng.js');
const gzip = (dir) =>
  readdirSync(dir)
    .filter((f) => f.endsWith('.js') && statSync(join(dir, f)).isFile())
    .reduce((n, f) => n + gzipSync(readFileSync(join(dir, f)), { level: 9 }).byteLength, 0);
const sizes = {};
const todo = Object.keys(variants);
await Promise.all(
  Array.from({ length: PARALLEL }, async () => {
    for (let name = todo.shift(); name; name = todo.shift()) {
      await run(`node "${ng}" build ${name}`, { cwd: app, maxBuffer: 1 << 26 });
      sizes[name] = gzip(join(app, 'dist', name, 'browser'));
    }
  }),
);

const scenarios = [
  { scenario: 'core (guardedSignal)', variant: 'core', target: 4 * 1024, budget: 6_144 },
  { scenario: 'immutableSignal + patchSignal only', variant: 'immutable', budget: 1_536 },
  { scenario: 'core + collectionGuard', variant: 'collections', budget: 6_656 },
  { scenario: 'core + provideSignalGuard', variant: 'configured', budget: 8_192 },
  { scenario: 'full public API', variant: 'full', target: 10 * 1024, budget: 10 * 1024 },
];
const results = scenarios.map((s) => {
  const gz = sizes[s.variant] - sizes.baseline;
  return { scenario: s.scenario, incrementalGzip: gz, target: s.target ?? null, targetMet: s.target ? gz <= s.target : null, budget: s.budget, withinBudget: gz <= s.budget };
});
console.table(results);
mkdirSync('reports', { recursive: true });
writeFileSync(
  'reports/size.json',
  JSON.stringify({ measuredAt: new Date().toISOString(), method: 'Angular CLI production build of a minimal zoneless app, gzip -9 of all JS, minus the same app without the library', angular: JSON.parse(readFileSync('node_modules/@angular/core/package.json', 'utf8')).version, baselineGzip: sizes.baseline, results }, null, 2) + '\n',
);
rmSync(app, { recursive: true, force: true });
for (const r of results.filter((x) => x.targetMet === false)) console.warn(`Design target not met: ${r.scenario} is ${r.incrementalGzip} B gzip (target ${r.target} B).`);
const failed = results.filter((r) => !r.withinBudget);
if (failed.length) {
  console.error(`Size budget exceeded: ${failed.map((r) => r.scenario).join(', ')}`);
  process.exitCode = 1;
}
