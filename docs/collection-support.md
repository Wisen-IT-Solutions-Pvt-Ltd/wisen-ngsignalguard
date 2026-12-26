# Map and Set

```typescript
import { collectionGuard, guardedSignal } from 'wisen-ngsignalguard';

const selected = guardedSignal(new Set<number>(), { name: 'selected', collections: collectionGuard });
selected().add(10); // NSG004

selected.update((current) => new Set(current).add(10)); // correct
```

For all signals: `provideSignalGuard({ collections: collectionGuard })`. It is a separate import so that it can be tree-shaken.

| Method | Suggested alternative |
|---|---|
| `set.add(v)` | `new Set(current).add(v)` |
| `set.delete(v)` | `new Set([...current].filter((x) => x !== v))` |
| `map.set(k, v)` | `new Map(current).set(k, v)` |
| `map.delete(k)` | `new Map([...current].filter(([x]) => x !== k))` |
| `clear()` | `new Set()`, `new Map()` |

## Behaviour

- Methods run on the original collection with their native results. `add()` and `set()` return the guarded collection, so chaining stays guarded.
- `size`, `has`, iteration, `forEach`, `instanceof` and `new Map(guarded)` work as usual.
- In `warn` mode a call that changes nothing is not reported, for example adding an existing member. In `throw` mode every mutating call is rejected.
- Map **values** are guarded when read. Their path contains `<entry>`; the key is never shown.
- Map **keys** and Set **members** are returned as they are. Lookups compare references, and a replaced reference would break them. Changes inside them are not detected.
- Subclasses of Map and Set are not guarded.
- Calling a prototype method directly, such as `Map.prototype.get.call(guardedMap, k)`, throws a `TypeError`, because a Proxy is not a Map internally.

Without `collectionGuard`, collections are stored as they are, and NSG011 is recorded once.

`Object.freeze` does not stop `add()` or `set()`, so `freeze` mode and `immutableSignal` cannot protect collections. The type of `immutableSignal` is `ReadonlyMap` or `ReadonlySet`, which protects at compile time only.
