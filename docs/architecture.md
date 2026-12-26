# Architecture

```text
guardedSignal(value, options)
  │  local options > provideSignalGuard() > defaults; off or production → signal(value)
  ▼
signal(engine.root(value))      a real Angular signal that stores the guarded value
  │  its own set() and update() are replaced by observed versions, which call the originals
  ▼
GuardEngine (one per signal)    epochs, update frames, de-duplication, diagnostics
  │  creates lazily
  ▼
GuardNode (one per object)      proxy handler: parent, key, depth; no reference to the object
```

| File | Role |
|---|---|
| `guarded-signal.ts` | Public factories and configuration lookup |
| `engine.ts` | Proxy handler, array methods, update analysis, diagnostics |
| `plain.ts` | Supported types, copy and freeze, `snapshot`, `unguard` |
| `path.ts` | Paths, redaction, fix examples |
| `collections.ts` | Map and Set |
| `immutable.ts` | `immutableSignal`, `patchSignal` |
| `service.ts`, `providers.ts` | History, statistics, console groups, reporters |

## Decisions

**The signal stores the guarded value.** Reads therefore go straight to Angular, and `asReadonly()`, `computed()`, templates and `toObservable()` need no special handling. Only the `set` and `update` properties of this one signal object are replaced.

**One callback, one equality call.** `update()` wraps your callback inside Angular's own `update()`. A custom `equal` is composed with a function that remembers the result.

**Paths without leaks.** A node knows its parent node and key, but not its object, so an old state is not kept alive by the parts it shares with the new one. Each new root starts an epoch. Links always lead to an equal or newer epoch and, within one epoch, to a smaller depth. That rules out cycles, also for circular data.

**Array methods run on the original array.** This makes one call one diagnostic, and lets `throw` mode reject it before it starts.

**Proxy invariants.** A read-only, non-configurable property must return its exact value, so its content is not guarded.

**Diagnostics cannot disturb the application.** They are created in `untracked()`. Exceptions of callbacks are caught. A finding raised while another one is being reported is dropped.

**Module-level state** consists of weak identity maps (proxy to original, objects frozen by the library), wrapped array methods, a counter for ids and a flag that some configuration uses `productionEnabled`. None of it holds application data or configuration.

## Differences from the original specification

- `rules` replaces the separate `detectSameReferenceUpdates`, `detectMutableUpdates`, `detectEqualitySuppression` and `detectReentrantUpdates` flags.
- `ownership: 'freeze'` does not exist, because `mode: 'freeze'` with `ownership: 'shared'` is the same.
- `privacy.includeValues` does not exist, because values are never recorded. `captureStack` replaces `includeStack`.
- There are no secondary entry points. `collectionGuard` and `provideSignalGuard` can be tree-shaken from the main one.
- `immutableSignal` throws the native `TypeError`, so development and production behave the same.
