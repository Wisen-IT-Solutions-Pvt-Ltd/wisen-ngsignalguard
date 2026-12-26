# wisen-ngsignalguard

**Catch signal mutations before they become reactive bugs.**

[Documentation](https://wisen-it-solutions-pvt-ltd.github.io/wisen-ngsignalguard/) · [npm](https://www.npmjs.com/package/wisen-ngsignalguard) · [GitHub](https://github.com/Wisen-IT-Solutions-Pvt-Ltd/wisen-ngsignalguard) · [Changelog](https://github.com/Wisen-IT-Solutions-Pvt-Ltd/wisen-ngsignalguard/blob/main/CHANGELOG.md)

`wisen-ngsignalguard` is a small Angular developer tool that finds code which changes a signal's value without going through the signal: `user().role = 'admin'`, `items().push(x)`, or an `update()` callback that mutates and returns the same object. It tells you where it happened and shows the immutable version.

A guarded signal is a real Angular signal. Dependency tracking, `computed()`, `effect()`, equality and change detection stay Angular's own, and in production builds `guardedSignal(value)` is simply `signal(value)`.

```text
[SignalGuard] WARNING NSG003: Array mutation detected

Signal: cart
Path: $.items
Operation: push()

The value was changed without the signal setter. Computed signals, effects and templates may not be notified.

Suggested alternative:

cart.update((current) => ({ ...current, items: [...current.items, newItem] }));
```

## Contents

[The problem](#the-problem) · [Features](#features) · [Installation](#installation) · [Quick start](#quick-start) · [What is detected](#what-is-detected) · [Update diagnostics](#update-diagnostics) · [Guard modes](#guard-modes) · [Immutable signals](#immutable-signals) · [Helpers](#helpers) · [Map and Set](#map-and-set) · [Configuration](#configuration) · [Diagnostic codes](#diagnostic-codes) · [Console and reporters](#console-and-reporters) · [Diagnostic service](#diagnostic-service) · [Object identity](#object-identity) · [Production](#production) · [SSR and zoneless](#ssr-hydration-and-zoneless) · [Compatibility](#angular-compatibility) · [Performance](#performance) · [Privacy](#privacy) · [API](#api-reference) · [Troubleshooting](#troubleshooting) · [FAQ](#frequently-asked-questions) · [Known limitations](#known-limitations) · [Who uses it](#who-uses-it) · [License](#authors-and-license)

## The problem

```typescript
const user = signal({ name: 'John', role: 'viewer' });
user().role = 'admin';                 // the object changed, the signal did not notify

const products = signal<Product[]>([]);
products().push(newProduct);           // same problem

cart.update((current) => {
  current.items.push(newItem);
  return current;                      // same reference: Angular treats it as "no change"
});
```

Nothing fails. The template is just out of date, sometimes, until something else triggers a render. These bugs are easy to write and slow to find.

## Features

- **Mutation detection** for objects, nested objects and arrays: assignment, deletion, `defineProperty`, index and `length` writes, and all nine mutating array methods, with exact paths.
- **Update diagnostics**: same-reference updates, mutable `update()` callbacks, reentrant writes, updates suppressed by a custom `equal`, and high-frequency writes (opt-in).
- **Copy-ready fixes** built from the real path and the signal's name.
- **Four modes**: `warn`, `throw`, `freeze`, `off`.
- **Honest confidence levels**: `confirmed`, `inferred` or `unknown`.
- **Privacy by default**: no state values in any diagnostic, and sensitive property names are redacted.
- **Standalone, zoneless, SSR and hydration ready.** No global registries, timers or patched Angular internals; public Angular APIs only.
- **Off in production** unless you opt in. `@angular/core` is the only peer dependency; `tslib` is the only runtime dependency.

Some additions for everyday work:

- **`guardedReadonly()`** protects values you do not own: `input()`, `computed()`, a store selector or a resource value.
- **`ignorePaths`** marks parts of the state that are mutable on purpose.
- **`rules`** changes the severity of any code, or turns it off.
- **`snapshot()`** makes a plain copy for `structuredClone`, `postMessage`, IndexedDB or a form draft. **`unguard()`** compares references.
- **`throw` mode in unit tests** turns every accidental mutation into a failing test.

## Installation

```bash
npm install wisen-ngsignalguard
```

Requires Angular 20, 21 or 22.

## Quick start

```typescript
import { guardedSignal } from 'wisen-ngsignalguard';

const user = guardedSignal({ name: 'John', role: 'viewer' }, { name: 'user' });

user().role = 'admin';                                    // reported: NSG001, $.role
user.update((current) => ({ ...current, role: 'admin' })); // correct
```

`guardedSignal()` takes the same value as `signal()` and returns Angular's `WritableSignal<T>`, so it is a drop-in replacement. Give it a `name`: it appears in every message, and Angular DevTools shows it too.

To configure the whole application:

```typescript
import { provideSignalGuard } from 'wisen-ngsignalguard';

export const appConfig: ApplicationConfig = {
  providers: [provideSignalGuard({ mode: 'warn', historyLimit: 100 })],
};
```

## What is detected

| Code you write | Reported as |
|---|---|
| `user().name = 'David'` | NSG001, `$.name` |
| `app().user.address.city = 'Chennai'` | NSG002, `$.user.address.city` |
| `delete user().name`, `Object.defineProperty(user(), …)` | NSG001 or NSG002 |
| `items().push(x)`, `pop`, `shift`, `unshift`, `splice`, `sort`, `reverse`, `fill`, `copyWithin` | NSG003, once per call |
| `items()[0] = x`, `items().length = 0`, `delete items()[2]` | NSG003 |
| `ids().add(1)`, `map().set(k, v)` with [`collectionGuard`](#map-and-set) | NSG004 |
| Changing an old value after the signal moved on | NSG008 |

Assigning the value a property already has is not reported. `Object.freeze(user())` is not a mutation.

The suggested alternative for an array operation:

| Mutation | Alternative |
|---|---|
| `push` | `[...items, newItem]` |
| `pop` / `shift` | `items.slice(0, -1)` / `items.slice(1)` |
| `unshift` | `[newItem, ...items]` |
| `splice` | `[...items.slice(0, start), ...newItems, ...items.slice(start + deleteCount)]` |
| `sort` / `reverse` | `[...items].sort(compare)` / `[...items].reverse()` |
| `fill` / `copyWithin` | the same method on `[...items]` |
| index write | `items.map((item, i) => (i === 0 ? newItem : item))` |

On ES2023 runtimes you can also use `toSorted()`, `toReversed()`, `toSpliced()` and `with()`. The suggestions avoid them so that they work with every target.

## Update diagnostics

**Mutable update callback (NSG006).** The callback changed the existing state. The message says whether it returned the same reference (nobody was notified), a new one (old references see the change too), or threw (the change stays). A callback is never run twice, and its errors reach you unchanged.

**Same-reference update (NSG005).** `user.set(user())` after an observed mutation is a `confirmed` warning. Without one it is only `info`, because setting the same object can be harmless. `update((c) => c)` without a mutation is the usual "no change" pattern and is not reported.

**Equality suppressed an update (NSG007).** You passed a new object, but your `equal` function said it was equal:

```typescript
const customer = guardedSignal({ id: 1, name: 'John' }, { equal: (a, b) => a.id === b.id });
customer.set({ id: 1, name: 'David' }); // still John
```

This is `info`, since it is often intended. Your function is called exactly when Angular calls it, never an extra time.

**Reentrant update (NSG010).** An `update()` callback wrote to its own signal; the outer return value replaces that write.

**High-frequency updates (NSG009, opt-in).** `updateFrequency: { enabled: true, threshold: 100, windowMs: 1000 }`. It counts write attempts on that signal, not effect runs or renders.

## Guard modes

| Mode | Direct mutation | How it works |
|---|---|---|
| `warn` (default) | Happens, and is reported | Proxy |
| `throw` | Rejected with `SignalMutationError` before anything changes | Proxy |
| `freeze` | Rejected by JavaScript with a `TypeError` | A deeply frozen copy, no Proxy |
| `off` | Happens | A plain `signal()` |

```typescript
const user = guardedSignal({ name: 'John' }, { name: 'user', mode: 'throw' });

try {
  user().name = 'David';
} catch (error) {
  if (error instanceof SignalMutationError) console.log(error.code, error.path, error.operation); // NSG012 $.name Assignment
}
```

`freeze` stores a frozen **copy**; your object is left alone. `ownership: 'shared'` freezes the object you pass in instead. `Object.freeze` does not protect Map, Set, Date or class instances.

The guard never repairs state and never forces a notification.

## Immutable signals

`immutableSignal()` freezes its value deeply in development **and** production, and its type is read-only at every level:

```typescript
const settings = immutableSignal({ theme: { dark: true } });

settings().theme.dark = false; // compile error, and a TypeError at runtime
settings.update((s) => ({ ...s, theme: { ...s.theme, dark: false } }));
```

It adds under 1 KB gzipped when used alone, because it does not need the diagnostic engine.

## Helpers

```typescript
patchSignal(user, { name: 'David' });                     // shallow, immutable, typed
patchSignal(user, (u) => ({ visits: u.visits + 1 }));     // works with any WritableSignal

readonly user = input.required<User>();
readonly safeUser = guardedReadonly(this.user, { name: 'user' }); // guard what you do not own

worker.postMessage(snapshot(state()));                    // plain, mutable deep copy
unguard(a) === unguard(b);                                // same underlying object?
```

`patchSignal` writes an explicit `undefined`, keeps the other nested references, and ignores `__proto__`, `constructor` and `prototype` keys.

## Map and Set

Pass `collectionGuard`; it is separate so that applications without it do not pay for it:

```typescript
const selectedIds = guardedSignal(new Set<number>(), { name: 'selectedIds', collections: collectionGuard });

selectedIds().add(10); // NSG004: selectedIds.update((current) => new Set(current).add(value));
```

Map values are guarded when read. Map keys and Set members are returned as they are, because their identity decides lookups. Subclasses are not guarded.

## Configuration

Order of precedence: options of the signal, then `provideSignalGuard()` of the nearest injector, then the defaults.

| Option | Default | Meaning |
|---|---|---|
| `mode` | `'warn'` | `'warn'`, `'throw'`, `'freeze'` or `'off'` |
| `enabled` | `true` | `false` is the same as `mode: 'off'` |
| `productionEnabled` | `false` | Keep the guard in production builds |
| `deep` / `maxDepth` | `true` / `20` | Guard nested values, and how deep |
| `ownership` | `'shared'`; `'clone'` in freeze mode | Keep your object, or store a copy |
| `rules` | `{}` | `{ NSG007: 'warning', NSG005: 'off' }` |
| `ignorePaths` | `[]` | `['$.cache', '$.rows[*].ui']`: mutable on purpose |
| `dedupeMs` | `1000` | Report the same finding once per period |
| `captureStack` | `false` | Add a stack trace |
| `updateFrequency` | off | `{ enabled, threshold: 100, windowMs: 1000 }` |
| `collections` | none | `collectionGuard` |
| `privacy` | see [Privacy](#privacy) | `{ redactKeys, sanitizePath }` |
| `onDiagnostic` | none | Called with each diagnostic |

Only for one signal: `name`, `equal`, `console: false`, `injector`. Only for `provideSignalGuard()`: `historyLimit` (100) and `console: { enabled, format, collapsed, level, codes, signals }`.

A signal finds the injector configuration when it is created in an injection context, such as a field of a component or service. Elsewhere, pass `injector` or use `inject(SignalGuardService).signal(value)`. Details: [configuration](https://wisen-it-solutions-pvt-ltd.github.io/wisen-ngsignalguard/configuration.html).

## Diagnostic codes

| Code | Title | Default severity |
|---|---|---|
| NSG001 | Direct mutation detected | warning |
| NSG002 | Nested mutation detected | warning |
| NSG003 | Array mutation detected | warning |
| NSG004 | Collection mutation detected | warning |
| NSG005 | Same-reference update | warning after a mutation, otherwise info |
| NSG006 | Mutable update callback | warning; info if `equal` still notified |
| NSG007 | Equality suppressed update | info |
| NSG008 | Possible stale-reference mutation | warning |
| NSG009 | High-frequency updates (opt-in) | warning |
| NSG010 | Reentrant signal update | warning |
| NSG011 | Unsupported object type | info |
| NSG012 | Mutation blocked | error (thrown) |
| NSG013 | Guard depth limit reached | info |
| NSG014 | Value already guarded by another signal | info |
| NSG015 | Diagnostic capacity exceeded | info |

`info` findings are recorded but not printed by default. Every code is explained in [diagnostic codes](https://wisen-it-solutions-pvt-ltd.github.io/wisen-ngsignalguard/diagnostic-codes.html).

## Console and reporters

Without any setup, warnings are printed as plain text. With `provideSignalGuard()` they become collapsed console groups that you can filter by level, code and signal name.

```typescript
provideSignalGuard({ console: { format: 'plain', level: 'info', signals: ['cart', /^user/] } }),
provideSignalGuardReporter({
  report(diagnostic) {
    if (diagnostic.severity === 'error') myLogger.log(diagnostic.code, diagnostic.path);
  },
}),
```

Pass a function to `provideSignalGuardReporter()` to use `inject()`. Reporters get frozen, sanitized data. Their exceptions are caught, they run outside dependency tracking, and findings they cause themselves are dropped.

## Diagnostic service

`provideSignalGuard()` also provides `SignalGuardService`:

```typescript
const guard = inject(SignalGuardService);

guard.diagnostics();        // signals: diagnostics, latestDiagnostic, statistics, enabled
guard.getDiagnostics({ code: 'NSG003', signalName: 'cart' });
guard.getStatistics();      // totals, blocked, per kind, top signals and codes
guard.exportJSON({ pretty: true });
guard.printSummary();       // console.table
guard.clearDiagnostics();
guard.disable();            // stops reports; throw and freeze keep blocking
```

Statistics count guarded signals that use this configuration since the start or the last `clearDiagnostics()`. They are not statistics about every signal in the application.

## Object identity

In `warn` and `throw` mode, objects are read through a `Proxy`:

```typescript
const value = { a: 1 };
const state = guardedSignal(value);

state() === state();          // true: reads are stable
state() === value;            // false in development, true in production
unguard(state()) === value;   // true everywhere
```

Production has no Proxy, so **do not compare a guarded value with the original object using `===`**; use `unguard()` or compare ids. `items().includes(original)`, `indexOf` and `lastIndexOf` handle both references. A value read from one guarded signal keeps its identity in another, so `selected() === products()[0]` works. `freeze` mode has no Proxy, but stores a copy. More: [object identity](https://wisen-it-solutions-pvt-ltd.github.io/wisen-ngsignalguard/object-identity.html).

## Production

In production builds, `guardedSignal()` returns `signal()`: no Proxy, no history, no console output, no blocking. This applies to `throw` and `freeze` too. `productionEnabled: true` keeps the guard. `immutableSignal()` always freezes.

The guard code stays in the bundle, because whether it is enabled is decided at runtime.

## SSR, hydration and zoneless

State belongs to each application's injector, so concurrent server requests do not share diagnostics, and nothing is written to the page or the hydration state. The library uses no `window`, `document`, zone.js or timers. Tested with concurrent `renderApplication()` calls, with hydration of server HTML, and with `provideZonelessChangeDetection()`.

## Angular compatibility

`npm run test:compatibility` installs the package into a clean project per Angular version, runs all tests against it, type-checks the source, and builds a consumer app with AOT.

| Angular | TypeScript | Tests | Type-check | Production build |
|---|---|---|---|---|
| 20.3.36 | 5.9.3 | 233 / 233 | pass | pass |
| 21.2.28 | 5.9.3 | 233 / 233 | pass | pass |
| 22.3.4 | 6.0.3 | 233 / 233 | pass | pass |

Measured on 2026-12-26. Peer dependency: `@angular/core >=20.0.0 <23.0.0`.

## Performance

**Bundle size**: gzipped JavaScript added to a minimal Angular 20 production build.

| Imports | Size | Design target |
|---|---|---|
| `immutableSignal`, `patchSignal` | 0.7 KB (689 B) | |
| `guardedSignal` | 5.8 KB (5,901 B) | 4 KB, not met |
| `guardedSignal`, `collectionGuard` | 6.2 KB (6,398 B) | |
| `guardedSignal`, `provideSignalGuard` | 7.4 KB (7,624 B) | |
| Everything | 8.3 KB (8,497 B) | 10 KB, met |

The core is larger than planned because the explanations and fix examples are part of it, so diagnostics work without any setup.

**Speed** (median per operation, development mode, Node 24.18, Intel Core i7-10870H):

| Operation | Native signal | `warn` | `freeze` |
|---|---|---|---|
| Read a primitive | 5 ns | 6 ns | 6 ns |
| Write a primitive | 11 ns | 30 ns | 27 ns |
| Read `s().count` | 5 ns | 48 ns | 9 ns |
| Read four levels deep | 11 ns | 407 ns | 20 ns |
| `update()` with a new object | 39 ns | 5.2 µs | 2.7 µs |
| Read 10,000 rows, first time | 0.18 ms | 27 ms | not measured |
| Read 10,000 rows, again | 0.14 ms | 9 ms | not measured |

A reported mutation costs about 7 to 13 µs, or 31 to 41 µs with a stack trace. In a production build, creating a `guardedSignal` takes about 0.12 µs against 0.05 µs for `signal`; afterwards it is the native signal. Memory did not grow over 200,000 updates and mutations. More: [performance](https://wisen-it-solutions-pvt-ltd.github.io/wisen-ngsignalguard/performance.html).

## Privacy

- Diagnostics contain property names and operations, **never values**. The library does not call getters or `toJSON`, and sends nothing anywhere.
- Property names containing `password`, `token`, `secret`, `apiKey`, `authorization`, `credential` or `sessionId` are shown as `<redacted>`. Add more with `privacy: { redactKeys: ['aadhaar'] }`.
- Keys that look like data (e-mail addresses, long numbers, long ids) are shown as `*`. Map keys are never shown.
- `privacy.sanitizePath` has the last word on paths; if it throws, the path becomes `[unavailable]`.
- Stack traces are off by default. URL query strings are removed from them.

Redaction is based on patterns, so review exports before you share them.

## API reference

| Export | Purpose |
|---|---|
| `guardedSignal(value, options?)` | `WritableSignal<T>` with mutation diagnostics |
| `guardedReadonly(source, options?)` | Guarded, read-only view of any signal |
| `immutableSignal(value, options?)` | Deeply frozen signal, also in production |
| `patchSignal(signal, patch)` | Shallow immutable patch |
| `snapshot(value)` | Plain, mutable deep copy |
| `unguard(value)` | The original object behind a guarded value |
| `collectionGuard` | Map and Set support |
| `provideSignalGuard(config?)` | Application or route configuration |
| `provideSignalGuardReporter(reporter)` | Adds a reporter |
| `SignalGuardService` | History, statistics, export |
| `SignalMutationError` | Thrown in `throw` mode |
| `formatDiagnostic(diagnostic)` | The console text of a diagnostic |

Types and signatures: [API reference](https://wisen-it-solutions-pvt-ltd.github.io/wisen-ngsignalguard/api-reference.html).

## Troubleshooting

**Nothing is reported.** Check that the build is a development build, that the signal was created with `guardedSignal`, and that the change goes through `state()` and not through the original object.

**`DataCloneError` with `structuredClone`, `postMessage` or IndexedDB.** These cannot copy a Proxy. Pass `snapshot(state())`.

**A `===` comparison is false in development.** One side is the original object. Use `unguard()` on both sides, or compare ids.

**My `provideSignalGuard()` settings are ignored.** The signal was created outside an injection context. Pass `injector`, or use `SignalGuardService.signal()`.

**A library mutates the value I pass to it.** Charts and grids often do. Pass `snapshot(state())`, or list the path in `ignorePaths`.

**I see each mutation only once.** Repeats within `dedupeMs` are counted but not reported again.

## Frequently asked questions

**Does it replace NgRx, Immer or signal stores?** No. It checks how signal values are changed and has no store or draft system. It works next to them.

**Does it observe every signal in my application?** No, only signals created with `guardedSignal()` or viewed through `guardedReadonly()`.

**Is `asReadonly()` enough?** It hides `set` and `update`, but the object inside can still be changed. The guard covers that too: a read-only view returns the same guarded value.

**Why not deep-freeze everything?** `freeze` mode does that, at the price of copying. `warn` leaves behaviour unchanged, which makes it easier to introduce in an existing application.

**Can I use it in unit tests?** Yes: `TestBed.configureTestingModule({ providers: [provideSignalGuard({ mode: 'throw' })] })`.

## Known limitations

- **Changes through the original reference are not seen.** After `guardedSignal(original)`, `original.name = 'x'` bypasses the Proxy. `ownership: 'clone'` or `freeze` mode closes this gap by storing a copy.
- Class instances, Date, DOM nodes, typed arrays, promises and similar objects are stored as they are; changes inside them are not detected.
- Children of a frozen object are returned unguarded, because JavaScript requires a Proxy to return the exact value there.
- A path shows how an object was last reached. An object referenced from several places has one path at a time.
- NSG008 is a hint, not proof: a moved object can look detached.
- The library cannot see Angular's reactive graph, so it does not detect effect loops or unnecessary renders.
- Development and production return different references; see [Object identity](#object-identity).

Full list: [limitations](https://wisen-it-solutions-pvt-ltd.github.io/wisen-ngsignalguard/limitations.html).

## Who uses it

Wisen IT Solutions uses wisen-ngsignalguard in its <a href="https://www.javascripttrainingcourses.com/frontend/angular-training/" title="Angular Course">Angular Course</a>. Participants build a cart with signals, watch the guard point out the `push()` that never reached the template, and then write the immutable update themselves. The library's own types, from generic inference to the recursive `DeepReadonly`, are a worked example in our <a href="https://www.javascripttrainingcourses.com/typescript-course/" title="TypeScript Course">TypeScript Course</a>. More courses are on the <a href="https://www.javascripttrainingcourses.com/" title="JavaScript Training Courses by Wisen IT Solutions">Wisen IT Solutions home page</a>.

## Support

For bug reports or feature requests, open an issue on [GitHub](https://github.com/Wisen-IT-Solutions-Pvt-Ltd/wisen-ngsignalguard/issues). Report security issues privately to [info@wisenitsolutions.com](mailto:info@wisenitsolutions.com). Please include your `wisen-ngsignalguard` and Angular versions and, where possible, the printed diagnostic.

## Authors and license

Kannan Wisen (Kannan Subash) and Gym Prathap, [Wisen IT Solutions](https://www.javascripttrainingcourses.com/ "Wisen IT Solutions"), Chennai, India.

Released under the MIT License. See the `LICENSE` file.
