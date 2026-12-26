# Array mutations

Each call of a mutating method is one NSG003 diagnostic, whatever number of elements it changes.

| Mutation | Suggested alternative |
|---|---|
| `items.push(x)` | `[...items, x]` |
| `items.pop()` | `items.slice(0, -1)` |
| `items.shift()` | `items.slice(1)` |
| `items.unshift(x)` | `[x, ...items]` |
| `items.splice(start, n, ...x)` | `[...items.slice(0, start), ...x, ...items.slice(start + n)]` |
| `items.sort(compare)` | `[...items].sort(compare)` |
| `items.reverse()` | `[...items].reverse()` |
| `items.fill(v)` | `[...items].fill(v)` |
| `items.copyWithin(t, s)` | `[...items].copyWithin(t, s)` |
| `items[i] = x` | `items.map((item, k) => (k === i ? x : item))` |
| `items.length = n` | `items.slice(0, n)` |
| `delete items[i]` | `items.filter((_, k) => k !== i)` |

ES2023 adds `toSorted()`, `toReversed()`, `toSpliced()` and `with()`. They are good choices when your browsers support them.

## Behaviour

- Return values, holes and errors are the native ones. `sort()`, `reverse()`, `fill()` and `copyWithin()` return the guarded array.
- In `throw` mode the call is rejected before the first element changes.
- In `warn` mode the method runs natively. If it fails halfway, for example on an array with a read-only element, the array may be partly changed, as in plain JavaScript.
- `pop`, `shift`, `splice` and sort callbacks give you the same element references as reading the array.
- `includes`, `indexOf` and `lastIndexOf` find an item by its original or its guarded reference. Callbacks do not: `items().find((x) => x === original)` compares a guarded with an original reference. Use `unguard(x) === original`.
- Mutating calls are always reported, even when they happen to change nothing, such as `sort()` on a sorted array.
- `Array.prototype.push.call(state().items, x)` skips the method wrapper. The individual writes are still seen, as several findings.
