# Object identity

A Proxy is a different reference from the object behind it. This is the most important difference between a guarded and a native signal.

| Expression, `warn` or `throw` mode | Development | Production |
|---|---|---|
| `state() === state()` | `true` | `true` |
| `state().a === state().a` | `true` | `true` |
| `guardedSignal(value)() === value` | **`false`** | `true` |
| `unguard(guardedSignal(value)()) === value` | `true` | `true` |
| `state.set(state())` keeps the reference | `true` | `true` |

## Rules

- **One proxy per object and signal.** An object referenced twice in the state is the same reference both times. Cycles work.
- **A proxy is never wrapped again.** After `state.update((c) => ({ ...c, n: 1 }))`, unchanged nested values keep their references, so `@for … track item` and memoized computed signals behave normally.
- **Moving a value to another guarded signal keeps it.** `selected.set(products()[0])` gives `selected() === products()[0]`. Its mutations are reported with the first signal's name and mode.
- **Protection wins over identity.** If a `throw` signal receives a value guarded by a `warn` signal, it uses its own proxy, and NSG014 is recorded.
- **The same original in two signals gives two proxies.** Two signals created from one constant are not `===` to each other in development.

## Comparing

```typescript
items().includes(original);                       // works with both references
items().find((x) => x.id === id);                 // best: compare ids
items().find((x) => unguard(x) === unguard(y));   // compare references
```

The same applies to `Map` keys and `WeakMap` keys: use the reference you read from the signal everywhere, or `unguard()` everywhere.

## Ownership

| | `shared` (default) | `clone` |
|---|---|---|
| Stored | your object | a copy of plain objects and arrays |
| `original.x = 1` changes the state | yes, unnoticed | no |
| Setting the same original twice | second time ignored by Angular | notifies again |
| Cost | none | proportional to new data |

With `clone`, parts that already belong to the signal are not copied again. Class instances, Map, Set and Date are kept by reference. Getters are copied, not called.

There is no option to detect earlier changes through the original reference. That would need a snapshot and a deep comparison on every read.

## Functions that cannot take a Proxy

`structuredClone`, `postMessage`, `history.pushState` and IndexedDB throw a `DataCloneError`. Use `snapshot(state())`. `JSON.stringify`, spread, `Object.keys` and `Array.isArray` work directly.
