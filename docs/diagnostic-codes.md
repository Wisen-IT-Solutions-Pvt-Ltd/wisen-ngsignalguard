# Diagnostic codes

Every diagnostic has a stable `code`, a `title`, `severity`, `confidence`, `signalId`, optionally `signalName`, `path`, `operation`, `relatedCode` and `stack`, a `message`, `suggestions` and a `timestamp`.

**Confidence**: `confirmed` was observed directly. `inferred` follows from what was observed. `unknown` may be harmless.

| Code | Meaning | What to do |
|---|---|---|
| **NSG001** Direct mutation | A property of the signal's object was changed | `update()` with a new object |
| **NSG002** Nested mutation | A property of a nested object was changed | Copy every level down to the change |
| **NSG003** Array mutation | A mutating method, index, `length` or `delete` | See [array mutations](array-mutations.md) |
| **NSG004** Collection mutation | A Map or Set was changed | Create a new Map or Set |
| **NSG005** Same-reference update | The signal was given the object it already holds | Return a new object. Ignore it if nothing changed |
| **NSG006** Mutable update callback | `update()` changed the existing state | Change a copy |
| **NSG007** Equality suppressed update | `equal` returned `true` for a new object | Check that `equal` compares enough |
| **NSG008** Possible stale reference | An object that seems to have left the state was changed | Read the signal again before you use it |
| **NSG009** High-frequency updates | More writes than `threshold` within `windowMs` | Look for effects, timers and handlers that repeat |
| **NSG010** Reentrant update | An `update()` callback wrote to its own signal | Do one write |
| **NSG011** Unsupported type | A value of this type is not guarded; once per type | Use plain data, or `collectionGuard` for Map and Set |
| **NSG012** Mutation blocked | `throw` mode rejected a change. `relatedCode` tells which kind | As for the related code |
| **NSG013** Depth limit | Objects below `maxDepth` are not guarded; once per signal | Raise `maxDepth` or flatten the state |
| **NSG014** Already guarded | A `throw` signal got a value guarded by a signal that does not block | Expect two references for one object, or use the same mode |
| **NSG015** Capacity exceeded | The history is full; the oldest entries are dropped | Raise `historyLimit` or fix the noisiest signal |

## Severity

NSG012 is an `error`. NSG005 is a `warning` after an observed mutation, otherwise `info`. NSG006 is a `warning`, or `info` when a custom `equal` still notified. NSG007, NSG011, NSG013, NSG014 and NSG015 are `info`. The others are `warning`. Change any of them with `rules`.

The console prints warnings and errors. NSG012 is not printed, because it is thrown; list it in `console.codes` to print it.

## Repeats

The same code, operation and path on one signal is reported once per `dedupeMs`. All positions of an array count as one path, so a loop over 1,000 rows gives one diagnostic. Repeats are included in the statistics.
