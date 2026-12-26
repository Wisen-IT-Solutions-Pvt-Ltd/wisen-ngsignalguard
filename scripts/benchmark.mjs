// Compares guarded signals with native signals, using the built package.
// Every number is the median of several rounds; the whole run takes under a minute.
// Usage: npm run build && npm run benchmark
import '@angular/compiler';
import { createEnvironmentInjector, enableProdMode, isDevMode, runInInjectionContext, signal } from '@angular/core';
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { cpus } from 'node:os';
import { pathToFileURL } from 'node:url';

const bundle = 'dist/wisen-ngsignalguard/fesm2022/wisen-ngsignalguard.mjs';
if (!existsSync(bundle)) {
  console.error('Run `npm run build` first.');
  process.exit(1);
}
const { collectionGuard, guardedSignal, immutableSignal, snapshot } = await import(pathToFileURL(bundle).href);
if (!isDevMode()) throw new Error('Benchmarks measure development mode.');

const ROUNDS = 9;
let sink = 0;
const results = [];
const median = (a) => [...a].sort((x, y) => x - y)[a.length >> 1];

/** `make()` prepares fresh state and returns the function that does all operations. */
function bench(group, name, operations, make) {
  const times = [];
  for (let i = 0; i < ROUNDS + 3; i++) {
    const run = make();
    const t = performance.now();
    run(operations);
    if (i >= 3) times.push(performance.now() - t); // the first rounds warm up the JIT
  }
  const ms = median(times);
  results.push({ group, name, operations, totalMs: +ms.toFixed(3), nsPerOp: +((ms * 1e6) / operations).toFixed(1) });
}

const quiet = { console: false };
const nested = () => ({ count: 0, user: { profile: { address: { city: 'Chennai' } } }, items: [1, 2, 3] });
const kinds = {
  'native signal': (v) => signal(v),
  'guard off': (v) => guardedSignal(v, { mode: 'off' }),
  'guarded (warn)': (v) => guardedSignal(v, quiet),
  'guarded (throw)': (v) => guardedSignal(v, { ...quiet, mode: 'throw' }),
  'guarded (freeze)': (v) => guardedSignal(v, { ...quiet, mode: 'freeze' }),
  immutableSignal: (v) => immutableSignal(v),
};

for (const [kind, make] of Object.entries(kinds)) {
  bench('primitive read', kind, 100_000, () => { const s = make(1); return (n) => { for (let i = 0; i < n; i++) sink += s(); }; });
  bench('primitive write', kind, 100_000, () => { const s = make(0); return (n) => { for (let i = 1; i <= n; i++) s.set(i); }; });
  bench('object write (new object with update)', kind, 100_000, () => { const s = make(nested()); return (n) => { for (let i = 0; i < n; i++) s.update((c) => ({ ...c, count: i })); }; });
  bench('property read s().count', kind, 100_000, () => { const s = make(nested()); return (n) => { for (let i = 0; i < n; i++) sink += s().count; }; });
  bench('nested read, 4 levels', kind, 10_000, () => { const s = make(nested()); return (n) => { for (let i = 0; i < n; i++) sink += s().user.profile.address.city.length; }; });
  bench('create signal', kind, 10_000, () => { const v = nested(); return (n) => { for (let i = 0; i < n; i++) sink += make(v)().count; }; });
}

const modes = {
  'warn, repeats suppressed': quiet,
  'warn, every one reported to a callback': { ...quiet, dedupeMs: 0, onDiagnostic: () => sink++ },
  'warn, reported with stack': { ...quiet, dedupeMs: 0, captureStack: true, onDiagnostic: () => sink++ },
};
for (const [name, options] of Object.entries(modes)) {
  bench('nested mutation', name, 1000, () => { const s = guardedSignal(nested(), options); return (n) => { for (let i = 0; i < n; i++) s().user.profile.address.city = String(i); }; });
  bench('array push', name, 1000, () => { const s = guardedSignal(nested(), options); return (n) => { for (let i = 0; i < n; i++) s().items.push(i); }; });
}
bench('nested mutation', 'throw (caught)', 1000, () => {
  const s = guardedSignal(nested(), { ...quiet, mode: 'throw' });
  return (n) => { for (let i = 0; i < n; i++) try { s().user.profile.address.city = 'x'; } catch { sink++; } };
});
bench('collection', 'Set.add, guarded', 1000, () => { const s = guardedSignal(new Set(), { ...quiet, collections: collectionGuard }); return (n) => { for (let i = 0; i < n; i++) s().add(i); }; });

const rows = (n) => Array.from({ length: n }, (_, id) => ({ id, tags: ['a'], meta: { open: false } }));
const big = rows(10_000);
for (const kind of ['native signal', 'guarded (warn)', 'immutableSignal']) {
  const make = kinds[kind];
  bench('10,000 rows: create signal', kind, 1, () => () => { sink += make(big)().length; });
  bench('10,000 rows: first full read', kind, 1, () => { const s = make(big); return () => { for (const r of s()) sink += r.meta.open ? 1 : r.id; }; });
  bench('10,000 rows: repeated full read', kind, 1, () => { const s = make(big); for (const r of s()) sink += r.meta.open ? 1 : r.id; return () => { for (const r of s()) sink += r.meta.open ? 1 : r.id; }; });
  bench('10,000 rows: append one immutably', kind, 1, () => { const s = make(big); for (const r of s()) sink += r.id; return () => s.update((l) => [...l, { id: -1, tags: [], meta: { open: false } }]); });
}
bench('10,000 rows: snapshot()', 'guarded (warn)', 1, () => { const s = guardedSignal(big, quiet); return () => { sink += snapshot(s()).length; }; });
const deep = {};
for (let i = 0, at = deep; i < 1000; i++) at = at.next = {};
for (const [name, options] of [['maxDepth 20 (default)', {}], ['maxDepth 2000', { maxDepth: 2000 }]]) {
  bench('1,000 levels deep: walk', name, 1000, () => { const s = guardedSignal(deep, { ...quiet, ...options }); return () => { for (let at = s(); at; at = at.next) sink++; }; });
}

// Memory: retained heap per item, after a forced collection.
const memory = [];
if (globalThis.gc) {
  const heap = () => { globalThis.gc(); globalThis.gc(); return process.memoryUsage().heapUsed; };
  const measure = (name, count, make) => {
    const samples = [];
    for (let i = 0; i < 5; i++) {
      const before = heap();
      globalThis.keep = make(count); // a global, so that nothing is collected early
      samples.push((heap() - before) / count);
      globalThis.keep = null;
    }
    memory.push({ name, count, bytesEach: Math.round(median(samples)) });
  };
  const fill = (make) => (n) => Array.from({ length: n }, () => make({ a: 1 }));
  measure('native signal({ a: 1 })', 20_000, fill(kinds['native signal']));
  measure('guardedSignal({ a: 1 })', 20_000, fill(kinds['guarded (warn)']));
  measure('proxy overhead per row read (2 objects)', 10_000, () => { const s = guardedSignal(big, quiet); for (const r of s()) sink += r.meta.open ? 1 : 0; return [s]; });
  const s = guardedSignal(nested(), quiet);
  const before = heap();
  for (let i = 0; i < 200_000; i++) { s.update((c) => ({ ...c, count: i })); s().user.profile.address.city = String(i % 7); }
  memory.push({ name: 'heap growth after 200,000 updates and mutations (total)', count: 1, bytesEach: heap() - before });
}

// Last, because production mode cannot be switched off again.
enableProdMode();
const root = createEnvironmentInjector([], { get: (_token, fallback) => fallback });
bench('create signal (production build)', 'native signal', 10_000, () => { const v = nested(); return (n) => { for (let i = 0; i < n; i++) sink += signal(v)().count; }; });
bench('create signal (production build)', 'guardedSignal, in an injection context', 10_000, () => { const v = nested(); return (n) => runInInjectionContext(root, () => { for (let i = 0; i < n; i++) sink += guardedSignal(v)().count; }); });
bench('create signal (production build)', 'guardedSignal, outside one', 10_000, () => { const v = nested(); return (n) => { for (let i = 0; i < n; i++) sink += guardedSignal(v)().count; }; });

console.table(results);
console.table(memory);
mkdirSync('reports', { recursive: true });
const angular = JSON.parse(readFileSync('node_modules/@angular/core/package.json', 'utf8')).version;
writeFileSync('reports/benchmark.json', JSON.stringify({ measuredAt: new Date().toISOString(), node: process.version, cpu: cpus()[0]?.model.trim(), angular, method: `median of ${ROUNDS} rounds after 3 warm-up rounds, development mode`, results, memory }, null, 2) + '\n');
if (sink === Infinity) console.log(sink);
